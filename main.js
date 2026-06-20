const { app, BrowserWindow, ipcMain, shell } = require('electron')
const path = require('path')

let mainWindow

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  mainWindow.loadFile('index.html')
  mainWindow.on('closed', () => { mainWindow = null })
}

app.whenReady().then(() => {
  if (app.dock) app.dock.setIcon(path.join(__dirname, 'icon.png'))
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('open-url', (_event, url) => {
  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    shell.openExternal(url)
  }
})

// ── Platform sessions ─────────────────────────────────────────────────────────
const enc = encodeURIComponent
const PLATFORM_PARTITION = 'persist:hiretrack-platforms'

const PLATFORMS = {
  linkedin:  {
    name: 'LinkedIn', color: '#0077B5',
    loginUrl: 'https://www.linkedin.com/login',
    domain: '.linkedin.com',
    // any of these indicate a real session
    authCheck: (cookies) => cookies.some(c =>
      ['li_at','li_rm','li_gc','JSESSIONID','liap'].includes(c.name)),
    // auto-close when URL leaves the login/auth flow
    loginSuccess: (url) => /linkedin\.com\/(feed|in\/|jobs|mynetwork|messaging)/i.test(url),
    searchUrl: (q, l) => `https://www.linkedin.com/jobs/search/?keywords=${enc(q)}&location=${enc(l||'')}&f_TPR=r604800`
  },
  indeed: {
    name: 'Indeed', color: '#003A9B',
    loginUrl: 'https://secure.indeed.com/auth',
    domain: '.indeed.com',
    authCheck: (cookies) => cookies.some(c =>
      ['indeed_sess','CTK','SURF','RQ'].includes(c.name)),
    loginSuccess: (url) => /indeed\.com\/(jobs|career|account|viewjob|homepage)/i.test(url) && !/auth|login/i.test(url),
    searchUrl: (q, l) => `https://www.indeed.com/jobs?q=${enc(q)}&l=${enc(l||'')}&fromage=7`
  },
  glassdoor: {
    name: 'Glassdoor', color: '#0CAA41',
    loginUrl: 'https://www.glassdoor.com/profile/login_input.htm',
    domain: '.glassdoor.com',
    authCheck: (cookies) => cookies.some(c =>
      ['gdId','gdSessionId','tl','gdUserMemberInfo'].includes(c.name)),
    loginSuccess: (url) => /glassdoor\.com\/(index|Jobs|job-listing|community)/i.test(url),
    searchUrl: (q, l) => `https://www.glassdoor.com/Job/jobs.htm?sc.keyword=${enc(q)}`
  },
  dice: {
    name: 'Dice', color: '#EB4B2A',
    loginUrl: 'https://www.dice.com/dashboard/login',
    domain: '.dice.com',
    authCheck: (cookies) => cookies.some(c =>
      ['GUIDSv2','dice_org_sess','dicePersist'].includes(c.name)),
    loginSuccess: (url) => /dice\.com\/(dashboard|jobs|search)/i.test(url) && !/login/i.test(url),
    searchUrl: (q, l) => `https://www.dice.com/jobs?q=${enc(q)}&location=${enc(l||'')}`
  }
}

function getPlatformSession() {
  const { session } = require('electron')
  return session.fromPartition(PLATFORM_PARTITION)
}

async function checkAllPlatformAuth() {
  const sess = getPlatformSession()
  const results = {}
  for (const [id, p] of Object.entries(PLATFORMS)) {
    const cookies = await sess.cookies.get({ domain: p.domain })
    // primary check: known auth cookie names
    // fallback: >4 cookies from domain means an active session almost certainly exists
    results[id] = p.authCheck(cookies) || cookies.length > 4
    console.log(`[Platform] ${id}: ${cookies.length} cookies, connected=${results[id]}`)
  }
  return results
}

ipcMain.handle('open-platform', (_event, platformId) => {
  const p = PLATFORMS[platformId]
  if (!p) return { success: false, error: 'Unknown platform' }

  const loginWin = new BrowserWindow({
    width: 520, height: 720,
    title: `Sign in to ${p.name} — close this window when done`,
    webPreferences: { partition: PLATFORM_PARTITION, nodeIntegration: false, contextIsolation: true }
  })
  loginWin.loadURL(p.loginUrl)

  return new Promise(resolve => {
    // Auto-close when we detect a successful login via URL change
    loginWin.webContents.on('did-navigate', async (_e, url) => {
      console.log(`[Platform] ${platformId} navigated to:`, url)
      if (p.loginSuccess && p.loginSuccess(url)) {
        console.log(`[Platform] ${platformId} login detected, closing window`)
        await new Promise(r => setTimeout(r, 1500)) // let cookies settle
        if (!loginWin.isDestroyed()) loginWin.close()
      }
    })

    loginWin.on('closed', async () => {
      const auth = await checkAllPlatformAuth()
      console.log(`[Platform] Auth state after ${platformId} login:`, auth)
      resolve({ success: true, auth })
    })
  })
})

ipcMain.handle('check-platform-auth', async () => checkAllPlatformAuth())

ipcMain.handle('disconnect-platform', async (_event, platformId) => {
  const p = PLATFORMS[platformId]
  if (!p) return { success: false }
  const sess = getPlatformSession()
  const cookies = await sess.cookies.get({ domain: p.domain })
  for (const c of cookies) {
    const url = `https://${c.domain.replace(/^\./, '')}${c.path || '/'}`
    await sess.cookies.remove(url, c.name).catch(() => {})
  }
  return { success: true, auth: await checkAllPlatformAuth() }
})

// ── Authenticated platform scraping ───────────────────────────────────────────
function scrapePageData(url) {
  return new Promise(resolve => {
    const win = new BrowserWindow({
      show: false, width: 1280, height: 900,
      webPreferences: { partition: PLATFORM_PARTITION, nodeIntegration: false, contextIsolation: true }
    })
    let done = false
    const finish = (data) => { if (done) return; done = true; try { win.destroy() } catch {} resolve(data) }
    setTimeout(() => finish({ text: '', links: [] }), 25000)
    win.webContents.on('did-fail-load', () => finish({ text: '', links: [] }))
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const data = await win.webContents.executeJavaScript(`
            (() => {
              const text = document.body.innerText;
              // Extract job-posting links — works for LinkedIn, Indeed, Glassdoor, Dice
              const links = [...document.querySelectorAll('a[href]')]
                .map(a => ({ href: a.href, label: (a.innerText || a.title || '').trim().slice(0, 120) }))
                .filter(l => /jobs\\/view\\/|viewjob|jk=|job-listing\\/|\\/jobs\\/[0-9]|\\/apply\\//i.test(l.href))
                .filter((l, i, arr) => arr.findIndex(x => x.href === l.href) === i) // dedupe
                .slice(0, 40);
              return { text, links };
            })()
          `)
          finish(data)
        } catch { finish({ text: '', links: [] }) }
      }, 4000)
    })
    win.loadURL(url)
  })
}

function buildPromptFilters({ level, empType, location, payRange, techStack, datePosted, benefits }) {
  const f = [
    level      && `Experience level: ${level}`,
    empType    && `Employment type: ${empType}`,
    location   && `Location: ${location}`,
    payRange   && `Salary: ${payRange}`,
    techStack  && `Skills: ${techStack}`,
    datePosted && `Posted within: ${datePosted}`,
    benefits?.length && `Benefits: ${benefits.join(', ')}`
  ].filter(Boolean)
  return f.length ? `Preferences: ${f.join(' | ')}` : ''
}

async function parseScrapedJobs(scraped, params) {
  const { apiKey, anthropicModel } = params
  if (!apiKey?.trim()) return { success: false, error: 'API key required to parse platform results.' }

  let Anthropic = require('@anthropic-ai/sdk')
  if (Anthropic.default) Anthropic = Anthropic.default
  const client = new Anthropic({ apiKey: apiKey.trim() })

  const platformContent = scraped.map(s => {
    const linkList = s.links?.length
      ? '\nJOB LINKS FOUND ON PAGE:\n' + s.links.map(l => `  ${l.label} → ${l.href}`).join('\n')
      : ''
    return `=== ${s.platform} ===\n${s.text.slice(0, 5000)}${linkList}`
  }).join('\n\n')
  const filters = buildPromptFilters(params)

  const prompt = `Extract job listings from this content scraped from ${scraped.map(s => s.platform).join(' and ')}.
${filters}

Match each listing's title/company to a URL from the "JOB LINKS FOUND ON PAGE" section when available.
Return ONLY a JSON array — no markdown, no explanation:
[{"company":"...","role":"...","location":"...","worktype":"remote|hybrid|onsite","salary":"...","url":"..."}]

If salary unknown use "Not listed". worktype must be remote, hybrid, or onsite.
Use the actual job posting URL — never a search results page URL.

CONTENT:
${platformContent}`

  try {
    const res = await client.messages.create({
      model: anthropicModel || 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      messages: [{ role: 'user', content: prompt }]
    })
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('')
    console.log('[Platform scrape] Parse response:', text.slice(0, 500))
    const jobs = parseJobsFromText(text)
    if (!jobs?.length) return { success: false, error: 'Could not parse listings from platform pages. Try the standard AI search instead.' }
    return { success: true, jobs: normaliseJobs(jobs, params.level), source: 'platforms' }
  } catch (err) {
    const status = err.status || err.statusCode
    const msg = err.error?.error?.message || err.message || String(err)
    return { success: false, error: `Parse error (${status || ''}): ${msg}` }
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────
const SENIOR_TITLE_RE = /\b(senior|sr\.?|staff|principal|lead|director|manager|head of|vp|vice president|architect|distinguished|founding)\b/i
const JUNIOR_LEVELS   = ['entry-level', 'entry level', 'junior', 'entry']

function normaliseJobs(jobs, level) {
  let result = jobs.map(j => ({
    ...j,
    worktype: ['remote', 'hybrid', 'onsite'].includes((j.worktype || '').toLowerCase())
      ? j.worktype.toLowerCase() : 'onsite'
  }))

  // Strip senior/lead titles when user wants entry-level
  if (level && JUNIOR_LEVELS.some(l => level.toLowerCase().includes(l))) {
    result = result.filter(j => !SENIOR_TITLE_RE.test(j.role || ''))
  }

  return result
}

function buildPrompt({ jobType, location, payRange, level, empType, datePosted, techStack, benefits }) {
  let filters = []
  if (level)      filters.push(`experience level: ${level}`)
  if (empType)    filters.push(`employment type: ${empType}`)
  if (location)   filters.push(`location: ${location}`)
  if (payRange)   filters.push(`salary: ${payRange}`)
  if (techStack)  filters.push(`skills: ${techStack}`)
  if (datePosted) filters.push(`posted within: ${datePosted}`)
  if (benefits && benefits.length) filters.push(`benefits: ${benefits.join(', ')}`)

  const filterStr = filters.length ? `\nFilters: ${filters.join(' | ')}` : ''

  return `Search LinkedIn Jobs, Indeed, Glassdoor, or Dice for: ${jobType} jobs${filterStr}

From the search results, extract 8–10 individual job listings. For each listing use the URL from the search result page — you do NOT need to visit every posting individually. Salary and work type may be approximate.

Return ONLY a valid JSON array — no markdown, no explanation, just the raw array:
[{"company":"Acme Corp","role":"Software Engineer","location":"Chicago, IL","worktype":"hybrid","salary":"$90k–$120k","url":"https://www.linkedin.com/jobs/view/..."}]

worktype must be one of: remote, hybrid, onsite
If salary is unknown use "Not listed".
If you find fewer than 8, return what you have. Do not say you cannot do this — always return whatever the search results contain.`
}

function parseJobsFromText(text) {
  // Try multiple extraction strategies
  const candidates = [
    // fenced code block with json tag
    text.match(/```json\s*([\s\S]*?)\s*```/)?.[1],
    // any fenced code block
    text.match(/```\s*([\s\S]*?)\s*```/)?.[1],
    // bare JSON array (greedy — finds the outermost [...])
    (() => {
      const start = text.indexOf('[')
      const end   = text.lastIndexOf(']')
      if (start !== -1 && end > start) return text.slice(start, end + 1)
    })()
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    } catch { /* try next */ }
  }
  return null
}

// ── Anthropic search ──────────────────────────────────────────────────────────
async function searchWithAnthropic(params) {
  const { jobType, location, payRange, apiKey, model } = params
  let Anthropic
  try {
    Anthropic = require('@anthropic-ai/sdk')
    if (Anthropic.default) Anthropic = Anthropic.default
  } catch {
    return { success: false, error: 'Anthropic SDK not found. Run: npm install @anthropic-ai/sdk' }
  }

  const client = new Anthropic({ apiKey: apiKey.trim() })
  const chosenModel = model || 'claude-haiku-4-5-20251001'
  const messages = [{ role: 'user', content: buildPrompt(params) }]

  try {
    for (let turn = 0; turn < 8; turn++) {
      const response = await client.messages.create({
        model: chosenModel,
        max_tokens: 8192,
        tools: [{ type: 'web_search_20250305', name: 'web_search' }],
        messages
      })

      messages.push({ role: 'assistant', content: response.content })

      if (response.stop_reason === 'end_turn') {
        const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('')
        console.log('[AI Search] Raw response text:', text.slice(0, 1000))
        const jobs = parseJobsFromText(text)
        if (!jobs || !jobs.length) {
          const snippet = text ? text.slice(0, 300) : '(empty response)'
          return { success: false, error: `No job listings parsed. AI said: "${snippet}${text.length > 300 ? '…' : ''}"` }
        }
        return { success: true, jobs: normaliseJobs(jobs, params.level) }
      }

      if (response.stop_reason === 'tool_use') continue
      break
    }
    return { success: false, error: 'Search did not complete. Please try again.' }

  } catch (err) {
    const status = err.status || err.statusCode
    const msg = (err.error?.error?.message) || (err.error?.message) || err.message || String(err)
    if (status === 401) return { success: false, error: `Auth failed (401): ${msg}` }
    if (status === 403) return { success: false, error: `Access denied (403): ${msg} — Add billing at console.anthropic.com` }
    if (status === 429) return { success: false, error: `Rate limited (429): ${msg}` }
    return { success: false, error: `Anthropic error ${status || ''}: ${msg}` }
  }
}

// ── Ollama + Brave Search ─────────────────────────────────────────────────────
async function searchWithOllama({ jobType, location, payRange, ollamaModel, braveKey }) {
  if (!braveKey || !braveKey.trim()) {
    return { success: false, error: 'Brave Search API key is required for local search. Get a free key at brave.com/search/api (2,000 free searches/month).' }
  }

  const model = ollamaModel || 'llama3.2'

  // 1. Check Ollama is running
  try {
    const ping = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(3000) })
    if (!ping.ok) throw new Error('not ok')
  } catch {
    return { success: false, error: 'Cannot reach Ollama. Make sure it\'s running: open a terminal and run  ollama serve' }
  }

  // 2. Build search query and hit Brave
  let query = `${jobType} job openings`
  if (location) query += ` ${location}`
  if (payRange) query += ` salary ${payRange}`

  let searchResults
  try {
    const braveRes = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=15`,
      {
        headers: {
          'Accept': 'application/json',
          'X-Subscription-Token': braveKey.trim()
        }
      }
    )
    if (!braveRes.ok) {
      const errText = await braveRes.text()
      return { success: false, error: `Brave Search error (${braveRes.status}): ${errText}` }
    }
    const data = await braveRes.json()
    searchResults = (data.web?.results || []).slice(0, 12)
  } catch (err) {
    return { success: false, error: `Brave Search failed: ${err.message}` }
  }

  if (!searchResults.length) {
    return { success: false, error: 'No search results returned. Try different keywords.' }
  }

  // 3. Format results and send to Ollama
  const context = searchResults
    .map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}\nSnippet: ${r.description || ''}`)
    .join('\n\n')

  // Build filter context string for the local model
  const filterNotes = [
    params.level    && `Experience: ${params.level}`,
    params.empType  && `Type: ${params.empType}`,
    params.techStack && `Skills: ${params.techStack}`,
    params.datePosted && `Posted: within ${params.datePosted}`,
    params.benefits?.length && `Benefits wanted: ${params.benefits.join(', ')}`
  ].filter(Boolean).join(' | ')

  const prompt = `You are a job listing extractor. Below are web search results for "${query}"${filterNotes ? ` (filters: ${filterNotes})` : ''}.

${context}

Extract every actual job posting from these results. For each job, output a JSON object with exactly these fields:
- company: the hiring company name
- role: the exact job title
- location: city/state or "Remote"
- worktype: exactly one of "remote", "hybrid", or "onsite"
- salary: salary/pay range if mentioned, otherwise "Not listed"
- url: the direct URL to the job listing

Return ONLY a valid JSON array. Skip results that are not job postings (e.g. articles, blog posts, company homepages).

JSON:`

  try {
    const ollamaRes = await fetch('http://localhost:11434/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        stream: false
      }),
      signal: AbortSignal.timeout(60000)
    })

    if (!ollamaRes.ok) {
      const errText = await ollamaRes.text()
      if (errText.includes('model') && errText.includes('not found')) {
        return { success: false, error: `Model "${model}" not found. Run: ollama pull ${model}` }
      }
      return { success: false, error: `Ollama error: ${errText}` }
    }

    const ollamaData = await ollamaRes.json()
    const text = ollamaData.message?.content || ''

    const jobs = parseJobsFromText(text)
    if (!jobs || !jobs.length) {
      return { success: false, error: 'The local model didn\'t return valid job data. Try llama3.2 or mistral.' }
    }
    return { success: true, jobs: normaliseJobs(jobs, params.level) }

  } catch (err) {
    if (err.name === 'TimeoutError') {
      return { success: false, error: 'Ollama timed out. Try a smaller model like llama3.2:3b.' }
    }
    return { success: false, error: `Ollama request failed: ${err.message}` }
  }
}

// ── IPC handler ───────────────────────────────────────────────────────────────
ipcMain.handle('search-jobs', async (event, params) => {
  const { jobType, provider, connectedPlatforms } = params

  if (!jobType?.trim()) return { success: false, error: 'Please enter a job type to search for.' }

  // Authenticated platform scraping takes priority
  if (connectedPlatforms?.length > 0) {
    const scraped = []
    for (const platformId of connectedPlatforms) {
      const p = PLATFORMS[platformId]
      if (!p) continue
      try {
        console.log(`[Platform scrape] Scraping ${p.name}...`)
        const data = await scrapePageData(p.searchUrl(params.jobType, params.location))
        if (data.text && data.text.length > 500) scraped.push({ platform: p.name, ...data })
      } catch (e) { console.error(`[Platform scrape] ${platformId} failed:`, e.message) }
    }
    if (scraped.length > 0) return await parseScrapedJobs(scraped, params)
  }

  if (provider === 'ollama') return await searchWithOllama(params)

  if (!params.apiKey?.trim()) return { success: false, error: 'Anthropic API key required. Add it in Settings.' }
  return await searchWithAnthropic(params)
})
