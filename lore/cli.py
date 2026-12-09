"""lore CLI — uv run lore init / uv run lore start --dev(一次起前后端,一边挂另一边自动停,Ctrl+C 全停)"""
import argparse
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def kill_tree(p: subprocess.Popen) -> None:
    if p.poll() is not None:
        return
    if sys.platform == "win32":
        # uv run -> uvicorn -> reload worker 是三层进程树,只有 taskkill /T 杀得干净
        # (Python 的 Popen.pid 在 Windows 下直接就是 Windows pid,无需 Git Bash 那套 ps -W 翻译)
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True)
    else:
        p.terminate()


def cmd_init(args: argparse.Namespace) -> None:
    env, example = ROOT / ".env", ROOT / ".env.example"
    if not env.exists() and example.exists():
        shutil.copy(example, env)
        print("[lore] .env 已从 .env.example 生成")
    web = ROOT / "web"
    if not (web / "node_modules").exists():
        subprocess.run(["pnpm", "install"], cwd=web, check=True)
    else:
        print("[lore] web/node_modules 已存在,跳过 pnpm install(uv sync 已由 uv run 隐式完成)")


def cmd_start(args: argparse.Namespace) -> None:
    procs = [
        subprocess.Popen(
            ["uv", "run", "uvicorn", "lore.main:app", "--reload", "--port", str(args.api_port)],
            cwd=ROOT,
        ),
        subprocess.Popen(
            ["node", "node_modules/vite/bin/vite.js", "--port", str(args.web_port)],
            cwd=ROOT / "web",
        ),
    ]
    print(f"[lore] api pid={procs[0].pid} -> :{args.api_port}, web pid={procs[1].pid} -> :{args.web_port}")
    try:
        while all(p.poll() is None for p in procs):
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            kill_tree(p)


def main() -> None:
    ap = argparse.ArgumentParser(prog="lore")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init", help="首次准备:生成 .env + 装 web 依赖(uv sync 由 uv run 隐式完成)")
    sp = sub.add_parser("start", help="一次起前后端")
    sp.add_argument("--dev", action="store_true", help="开发模式(当前唯一模式,占位对齐 DeepTutor 的 start --dev)")
    sp.add_argument("--api-port", type=int, default=8173)
    sp.add_argument("--web-port", type=int, default=5173)
    args = ap.parse_args()
    {"init": cmd_init, "start": cmd_start}[args.cmd](args)
