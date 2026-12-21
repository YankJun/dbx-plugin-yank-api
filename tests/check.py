"""直接验证交付包，在本机回环地址测试 Windows 后端。"""
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
manifest = json.loads((ROOT / "manifest.json").read_text("utf-8"))


def digest(b):
    return hashlib.sha256(b).hexdigest()


def check(target):
    package = ROOT / "dist" / f"{manifest['id']}-{manifest['version']}-{target}.dbxp"
    meta = json.loads(package.with_suffix(".artifact.json").read_text("utf-8"))
    assert meta["sha256"] == digest(package.read_bytes()) and meta["size"] == package.stat().st_size
    assert meta["target"] == target and meta["url"] == package.name
    with zipfile.ZipFile(package) as z:
        checks = json.loads(z.read("checksums.json"))
        assert checks["algorithm"] == "sha256"
        assert set(checks["files"]) == set(z.namelist()) - {"checksums.json"}
        for k, v in checks["files"].items():
            assert digest(z.read(k)) == v
            if k.startswith(("ui/", "assets/")):
                assert (ROOT / k).read_bytes() == z.read(k)
        m = json.loads(z.read("manifest.json"))
        name = m["entrypoints"]["backend"]["executable"]
        assert name.startswith("bin/" + target + "/")
        b = z.read(name)
        if target == "windows-x64":
            offset = struct.unpack_from("<I", b, 60)[0]
            assert b[offset:offset+6] == b"PE\0\0\x64\x86"
            print("Windows x64 包校验通过")
            return b
        assert z.getinfo(name).external_attr >> 16 & 0o111 == 0o111
        assert b[:6] == b"\x7fELF\x02\x01" and struct.unpack_from("<H", b, 18)[0] == 183
        off = struct.unpack_from("<Q", b, 32)[0]
        length, count = struct.unpack_from("<HH", b, 54)
        types = [struct.unpack_from("<I", b, off+i*length)[0] for i in range(count)]
        assert 1 in types and 2 not in types and 3 not in types and b"GLIBC_" not in b
        print("Linux AArch64 ELF 校验通过，无 PT_INTERP、PT_DYNAMIC 或 GLIBC_ 版本依赖")


class Echo(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path == "/slow":
            self.connection.settimeout(4)
            self.connection.recv(1)
            return
        self.send_response(307 if self.path == "/redirect" else 201)
        self.send_header("Location", "/echo")
        self.end_headers()
        if self.path == "/large":
            self.wfile.write(b"x" * (1024*1024+1))
        else:
            self.wfile.write(self.headers.get("X-Value", "").encode())
            self.wfile.write(self.rfile.read(int(self.headers.get("Content-Length", "0"))))


check("linux-arm64")
program = check("windows-x64")
with tempfile.TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1", 0), Echo) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    # Windows 可能在进程退出后短暂占用可执行文件，按内容缓存，工作区仍单独隔离。
    exe = ROOT / ".tools" / ("test-" + digest(program) + ".exe")
    exe.parent.mkdir(exist_ok=True)
    if not exe.exists() or exe.read_bytes() != program:
        exe.write_bytes(program)
    proc = subprocess.Popen([exe], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                            encoding="utf-8", env=dict(os.environ, DBX_PLUGIN_DATA_DIR=temp))
    watchdog = threading.Timer(20, proc.kill)
    watchdog.start()

    def write(method, params, i=1):
        print(json.dumps(dict(jsonrpc="2.0", id=i, method=method, params=params)), file=proc.stdin, flush=True)

    def rpc(action, **params):
        write(action, params)
        return json.loads(proc.stdout.readline())

    try:
        init = rpc("plugin/initialize", host={"protocolVersions":[1]})["result"]
        assert init["plugin"] == {"id":manifest["id"], "version":manifest["version"]}
        old = rpc("workspace/load")["result"]
        assert old["data"] is None
        args = dict(revision=old["revision"], data={"name":"测试"})
        assert "result" in rpc("workspace/save", **args)
        assert rpc("workspace/load")["result"]["data"] == args["data"]
        assert "error" in rpc("workspace/save", **args)
        base = "http://127.0.0.1:" + str(server.server_port)
        params = dict(token="1", method="POST", timeout=3, body="测试", headers=[["X-Value","ok"]])
        r = rpc("http/send", url=base+"/echo", **params)["result"]
        assert r["status"] == 201 and r["body"] == "ok测试"
        assert rpc("http/send", url=base+"/redirect", **params)["result"]["status"] == 307
        assert rpc("http/send", url=base+"/redirect", follow=True, **params)["result"]["status"] == 201
        assert rpc("http/send", url=base+"/large", **params)["result"]["truncated"]
        assert "error" in rpc("http/send", url="file:///bad", **params)
        write("http/send", dict(params, url=base+"/slow"))
        write("http/cancel", {"token":"1"}, 2)
        replies = [json.loads(proc.stdout.readline()) for _ in range(2)]
        assert any("canceled" in r.get("error",{}).get("message","") for r in replies)
        print("握手、持久化、冲突、请求、重定向、截断、协议限制与取消通过")
    finally:
        proc.stdin.close()
        proc.wait()
        watchdog.cancel()
        server.shutdown()
