#!/usr/bin/env python3
"""Optional real-browser UI smoke tests. Install Python Playwright and Chromium first.

Usage: python tests/browser-smoke.py [--actual-engine] [--native-file FILE] [--native-generate-seed CODE] [--screenshots /tmp/isaac]
Without --actual-engine a synthetic browser-only contract fixture exercises
rendering. It is not shipped as app data and is not evidence of game parity.
"""
import argparse
import functools
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright, expect


ROOT = Path(__file__).resolve().parents[1]
BEDROCK = "B911 99AC"
PINNED_BUILD = "tboistable29:cda4007dfedbc010e90d313efaea51a2b73f0cac"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def run(args):
    process = server = None
    if args.actual_engine:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        process = subprocess.Popen(["node", "scripts/serve.mjs"], cwd=ROOT, text=True,
                                   env={**os.environ, "PORT":str(port)}, stdout=subprocess.PIPE)
        assert f"http://127.0.0.1:{port}/" in process.stdout.readline()
    else:
        handler = functools.partial(QuietHandler, directory=str(ROOT))
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        port = server.server_port
        threading.Thread(target=server.serve_forever, daemon=True).start()
    errors = []
    try:
        with sync_playwright() as p:
            chrome = os.environ.get("CHROMIUM_PATH") or shutil.which("chromium")
            options = {"executable_path": chrome} if chrome else {}
            browser = p.chromium.launch(**options)
            page = browser.new_page(viewport={"width": 1365, "height": 900})
            page.on("pageerror", lambda error: errors.append(str(error)))
            if not args.actual_engine:
                page.route("**/engine.mjs", lambda route: route.fulfill(
                    content_type="text/javascript", body="""
                    export async function predict(config, { recording } = {}) {
                      if (recording && recording.seed !== config.seed) return {
                        status:"mismatch", reason:"The test recording does not match the entered seed."
                      };
                      if (recording) return recording.outcome;
                      return {status:"unavailable",reason:"No pinned game recording was provided."};
                    }
                    """,
                ))
            page.goto("http://127.0.0.1:" + str(port), wait_until="networkidle")
            expect(page.get_by_role("heading", name="Before you descend.")).to_be_visible()
            expect(page.locator(".brand img")).to_be_visible()
            expect(page.get_by_text("No run loaded")).to_be_visible()
            expect(page.get_by_text("Same seed does not mean same run.")).to_be_visible()
            if args.screenshots:
                args.screenshots.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=args.screenshots / "desktop-initial.png")

            seed_input = page.get_by_label("Run seed")
            seed_input.fill("B911 99AA")
            page.get_by_role("button", name="Check run").click()
            assert "checksum" in seed_input.evaluate("el => el.validationMessage")
            seed_input.fill("b91199ac")
            page.get_by_role("button", name="Check run").click()
            expect(page.locator("#result-status")).to_have_text("No verified outcome")
            expect(seed_input).to_have_value(BEDROCK)
            expect(page.locator(".map-board")).to_have_count(0)
            expect(page.locator("#used-config")).to_contain_text("Save unknown")
            expect(page.locator("#constraint-strip")).to_be_visible()

            page.get_by_label("Character").select_option(label="Eden")
            expect(page.locator("#result-status")).to_have_text("Inputs changed")
            expect(page.locator("#used-config")).to_be_hidden()
            page.get_by_label("Character").select_option(label="Isaac")
            upload = page.get_by_label("Run recording")
            upload.set_input_files({"name":"malformed.json","mimeType":"application/json","buffer":b"["})
            page.get_by_role("button", name="Check run").click()
            expect(page.get_by_role("alert")).to_contain_text("could not be read as JSON")
            page.get_by_role("button", name="Remove attachment").click()
            expect(page.get_by_role("alert")).to_be_hidden()

            floors = [{"id":"1", "name":"Synthetic Basement I", "status":"observed",
                       "rooms":[
                           {"id":"start","x":1,"y":1,"width":1,"height":1,"dimension":0,
                            "type":"normal","isStart":True,"doors":["treasure"],"doorsObserved":True},
                           {"id":"treasure","x":2,"y":1,"width":1,"height":1,"dimension":0,
                            "type":"treasure","doors":["start"],"doorsObserved":True},
                           {"id":"branch","x":3,"y":1,"width":2,"height":2,"type":"normal",
                            "dimension":1,"cells":[[3,1],[4,1],[4,2]]},
                           {"id":"unplaced","type":"devil","name":"Off-grid Devil room"},
                       ],
                       "items":[
                           {"source":"treasure","status":"observed","name":"UI fixture item",
                            "roomId":"treasure","collectibleId":53,"firstFrame":77,"visit":2,"price":-1,"optionGroup":3},
                           {"source":"devil","status":"unobserved"},
                           {"source":"angel","status":"observed-empty"},
                       ]},
                      {"id":"2","name":"Synthetic Basement II","rooms":[],"items":[]}]
            floors.extend({"id":str(i), "name":f"Synthetic floor {i}", "rooms":[], "items":[]}
                          for i in range(3, 64))
            fixture = {
                "schemaVersion":1, "kind":"isaac-observation", "seed":BEDROCK, "method":"instrumented",
                "context":{"seed":BEDROCK,"character":"Isaac","difficulty":"normal",
                           "route":"Custom route", "unlockProfile":"synthetic fixture",
                           "actions":["A first choice","B second choice"]},
                "nativeRun":{"seed":BEDROCK,"playerType":0,"playerName":"Isaac",
                             "difficulty":0,"players":1,"challenge":0,"continued":False},
                "portBuild":PINNED_BUILD, "floors":floors,
                "outcome":{"status":"observed","portBuild":PINNED_BUILD,"floors":floors,
                           "constraints":["This is not a real run."]},
            }
            upload.set_input_files({"name":"observation.json","mimeType":"application/json",
                                    "buffer":json.dumps(fixture).encode()})
            page.get_by_role("button", name="Use recorded run setup").click()
            expect(page.get_by_label("Route", exact=True)).to_have_value("Custom route")
            expect(page.get_by_label("Save profile ID or checksum")).to_have_value("synthetic fixture")
            expect(page.get_by_label("Character")).to_have_value("0")
            page.get_by_role("button", name="Check run").click()
            expect(page.locator("#result-status")).to_have_text("Imported recording")
            expect(page.get_by_text("file's origin is not authenticated", exact=False)).to_be_visible()
            expect(page.locator("#used-config")).to_contain_text(PINNED_BUILD)
            expect(page.locator("svg .room.start")).to_have_count(1)
            expect(page.locator("svg .connector")).to_have_count(1)
            expect(page.locator(".map-board")).to_have_count(2)
            expect(page.get_by_text("Dimension 1", exact=True)).to_be_visible()
            expect(page.get_by_text("Dimension not recorded", exact=True)).to_be_visible()
            expect(page.get_by_text("Off-grid Devil room", exact=False)).to_be_visible()
            expect(page.get_by_text("Treasure room · UI fixture item", exact=True)).to_be_visible()
            expect(page.get_by_text("Collectible #53", exact=False)).to_contain_text("Visit 2")
            expect(page.get_by_text("Collectible #53", exact=False)).to_contain_text("Option group 3")
            expect(page.get_by_text("No pickup when recorded", exact=True)).to_be_visible()
            expect(page.get_by_text("Not recorded", exact=True)).to_be_visible()
            expect(page.get_by_role("link", name="Synthetic floor 63")).to_be_visible()
            page.get_by_role("link", name="Synthetic Basement II").click()
            assert page.locator("#atlas-floor-2").evaluate("el => el.open")
            if args.screenshots:
                page.screenshot(path=args.screenshots / "desktop-illustrative-layout.png", full_page=True)
            seed_input.fill("B911 992E")
            page.get_by_role("button", name="Check run").click()
            expect(page.locator("#result-status")).to_have_text("Recording mismatch")
            expect(page.locator(".map-board")).to_have_count(0)

            if args.native_file:
                observed = json.loads(args.native_file.read_text())
                upload.set_input_files(str(args.native_file))
                page.get_by_role("button", name="Use recorded run setup").click()
                expect(seed_input).to_have_value(observed["context"]["seed"])
                page.get_by_role("button", name="Check run").click()
                expect(page.locator("#result-status")).to_have_text("Imported recording")
                expect(page.locator("#used-config")).to_contain_text(observed["portBuild"])
                expect(page.locator(".floor")).to_have_count(len(observed["floors"]))
                expect(page.locator("#atlas-floor-1")).to_contain_text(observed["floors"][0]["name"])
                expect(page.locator("#atlas-floor-1 svg .room.start")).to_be_visible()
                if args.screenshots:
                    page.screenshot(path=args.screenshots / "desktop-native-observation.png", full_page=True)

            # Browser race regression using a paused request; no game parity claim.
            pending = []
            page.route("**/api/capabilities", lambda route: route.fulfill(
                json={"firstFloor":{"enabled":True, "unlockProfile":"fresh disposable port profile"}},
            ))
            page.route("**/api/first-floor", lambda route: pending.append(route))
            page.reload(wait_until="networkidle")
            generate = page.get_by_role("button", name="Generate first-floor map")
            expect(generate).to_be_enabled()
            seed_input.fill(BEDROCK)
            generate.click()
            expect(page.locator("#result-status")).to_have_text("Running port…")
            seed_input.fill("B911 992E")
            expect(page.locator("#result-status")).to_have_text("Inputs changed")
            expect(generate).to_be_disabled()
            assert len(pending) == 1
            pending.pop().fulfill(status=200, json={"recording":fixture})
            expect(generate).to_be_enabled()
            expect(page.locator("#result-status")).to_have_text("Inputs changed")
            expect(page.locator(".map-board")).to_have_count(0)
            page.unroute("**/api/first-floor")
            page.unroute("**/api/capabilities")

            if args.native_generate_seed:
                page.reload(wait_until="networkidle")
                generate = page.get_by_role("button", name="Generate first-floor map")
                expect(generate).to_be_enabled()
                page.get_by_label("Character").select_option(label="Eden")
                expect(generate).to_be_disabled()
                page.get_by_label("Character").select_option(label="Isaac")
                expect(generate).to_be_enabled()
                seed_input.fill(args.native_generate_seed)
                generate.click()
                assert not seed_input.evaluate("el => el.validationMessage")
                expect(page.locator("#result-status")).to_have_text("Generated first floor", timeout=460_000)
                expect(page.locator("#used-config")).to_contain_text("Generated by local port")
                expect(page.locator(".floor")).to_have_count(1)
                expect(page.locator("#atlas-floor-1 svg .room.start")).to_be_visible()
                if args.screenshots:
                    page.screenshot(path=args.screenshots / "desktop-native-generation.png", full_page=True)

            page.set_viewport_size({"width": 390, "height": 844})
            page.reload(wait_until="networkidle")
            expect(page.get_by_role("heading", name="Run setup")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            if args.screenshots:
                page.screenshot(path=args.screenshots / "mobile-initial.png", full_page=True)
            assert not errors, errors
            browser.close()
    finally:
        if server:
            server.shutdown()
        if process:
            process.terminate()
            process.wait(timeout=5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--actual-engine", action="store_true")
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--native-file", type=Path)
    parser.add_argument("--native-generate-seed")
    args = parser.parse_args()
    if args.native_generate_seed and (not args.actual_engine or not os.environ.get("ISAAC_PINNED_LOADER")):
        parser.error("--native-generate-seed requires --actual-engine and ISAAC_PINNED_LOADER")
    if args.native_file and not args.actual_engine:
        parser.error("--native-file requires --actual-engine")
    run(args)
    print("Browser UI smoke tests passed.")
