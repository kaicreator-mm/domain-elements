"""Serve repository root on 127.0.0.1:8276, pass Chromium path."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[1], args=["--no-sandbox"])
    for width in (1280, 390):
        page = browser.new_page(viewport={"width": width, "height": 850})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:8276/examples/r7/")
        result = page.evaluate(Path(__file__).with_name("probe.js").read_text())
        assert result["busy"][0] == 2 and "newest" in result["busy"][1]
        assert result["afterReset"] is None and result["resetErr"] == "TypeError", result
        assert result["raw"] == [{"values":{"id":"my draft"}, "valid":False, "pending":True}]
        assert "匹配 4" in result["cursor"] and "授权总数 12" in result["cursor"]
        assert result["reentry"] == ["C", None, True]
        assert result["oldSubmit"] == 0 and not result["opens"]
        assert result["late"]["raw"] == "{" and result["late"]["rebase"]
        assert not set(result).intersection(["clobber","append","querySelectorAll","addEventListener","elements","onsubmit"])
        assert not errors, errors
        print(width, "R7 browser PASS")
        page.close()
