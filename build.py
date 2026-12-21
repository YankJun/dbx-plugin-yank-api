"""在 Windows x64 上构建两个 DBX 安装包。"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
TOOLS = ROOT / ".tools"
DIST = ROOT / "dist"
MANIFEST = json.loads((ROOT / "manifest.json").read_text("utf-8"))
PREFIX = f"{MANIFEST['id']}-{MANIFEST['version']}-"
WIN = DIST / (PREFIX + "windows-x64.dbxp")
ARM = DIST / (PREFIX + "linux-arm64.dbxp")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2).encode()


def package_arm(executable):
    # 官方 CLI 仅允许在同架构主机上构建，复用其生成的公共资源与清单。
    with zipfile.ZipFile(WIN) as template:
        files = {k: template.read(k) for k in template.namelist()
                 if k.startswith(("assets/", "ui/")) and not k.endswith("/")}
        manifest = json.loads(template.read("manifest.json"))
    name = "bin/linux-arm64/dbx-plugin-yank-api"
    manifest["entrypoints"]["backend"]["executable"] = name
    files["manifest.json"] = encode(manifest)
    files[name] = executable.read_bytes()
    files["checksums.json"] = encode({"algorithm": "sha256", "files": {
        k: sha(v) for k, v in sorted(files.items())}})
    with zipfile.ZipFile(ARM, "w") as archive:
        for path, data in files.items():
            info = zipfile.ZipInfo(path)
            info.create_system = 3
            info.external_attr = (0o100755 if path == name else 0o100644) << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    ARM.with_suffix(".artifact.json").write_bytes(encode({
        "target": "linux-arm64", "url": ARM.name,
        "sha256": sha(ARM.read_bytes()), "size": ARM.stat().st_size}))


if __name__ == "__main__":
    os.chdir(ROOT)
    env = dict(os.environ, CGO_ENABLED="0", GOOS="windows", GOARCH="amd64",
               GOCACHE=str(TOOLS / "cache"), GOPATH=str(TOOLS / "gopath"))
    env["PATH"] = os.pathsep.join([str(TOOLS / "go/bin"), str(TOOLS / "node_modules/.bin"), env["PATH"]])
    cli = shutil.which("dbx-plugin.cmd", path=env["PATH"])
    go = shutil.which("go.exe", path=env["PATH"])
    if not cli or not go:
        raise SystemExit("请先准备 Go 和 DBX CLI，详见 docs/README.md")
    subprocess.run([cli, "package", ".", "--target", "windows-x64"], env=env, check=True)
    env.update(GOOS="linux", GOARCH="arm64", GOARM64="v8.0")
    binary = TOOLS / "linux-arm64"
    subprocess.run([go, "build", "-trimpath", "-ldflags=-s -w", "-o", binary, "."],
                   cwd=ROOT / "backend", env=env, check=True)
    package_arm(binary)
    print(ARM)
