.PHONY: install dev build clean rebuild open install-app reset-data help

install:
	npm install

dev:
	npx electron .

build:
	npm run build

clean:
	rm -rf dist

rebuild: clean install build

open:
	open dist/mac*/HireTrack.app

install-app: build
	cp -r dist/mac*/HireTrack.app /Applications/HireTrack.app
	@echo "✓ HireTrack installed to /Applications"

reset-data:
	rm -rf ~/Library/Application\ Support/hiretrack
	rm -rf ~/Library/Application\ Support/HireTrack

help:
	@echo ""
	@echo "  make install        Install dependencies"
	@echo "  make dev            Run in development mode"
	@echo "  make build          Build HireTrack.app"
	@echo "  make install-app    Build and move to /Applications"
	@echo "  make open           Open the built app"
	@echo "  make rebuild        Clean, reinstall, and rebuild"
	@echo "  make clean          Delete the dist/ folder"
	@echo "  make reset-data     Wipe all saved jobs, keys, and logins"
	@echo ""
