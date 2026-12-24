"""Optional: python smoke.py <standalone.html> [chromium executable]"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2] if len(sys.argv)>2 else None)
    for w, h in [(1280,940), (390,844)]:
        page = browser.new_page(viewport={'width': w,'height': h})
        page.set_default_timeout(3000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request',lambda req: errors.append(req.url) if not req.url.startswith('file:') else None)
        page.goto(Path(sys.argv[1]).resolve().as_uri())
        assert not errors, errors
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert page.locator('#dag .task').count()==6
        assert page.locator('#dag path').count()==8
        page.locator('#dag .task').last.click()
        log=page.locator('#chat article')
        assert log.count()==4 and 'D01' in log.last.inner_text()
        draft=page.locator('#chat textarea')
        draft.fill('进度')
        draft.press('Control+Enter')
        assert '3 / 6' in log.last.inner_text()
        page.locator('#chat input').fill('D01')
        assert log.count()==1
        page.locator('#chat input').fill('')
        rows=page.locator('#list tbody tr')
        page.locator('#list button',has_text='下一页').click()
        assert rows.count()==2
        page.locator('#list th button').first.click()
        page.locator('#list th button').first.click()
        assert 'D01' in rows.first.inner_text()
        page.locator('#list input').fill('检查对齐')
        assert rows.count()==1
        rows.first.locator('button').click()
        assert 'B01' in log.last.inner_text()
        assert not errors, errors
        print(w,'PASS')
        page.close()
    browser.close()
