"""Copy one ChatGPT login in an isolated, offline helper (ADR-0244).

Neither mounted home is a trusted working directory. Run with python3 -I.
No credentials, paths or provider diagnostics leave this process.
"""
import json
import os
import secrets
import stat
import subprocess
import tempfile

LIMIT = 256 * 1024
DIRECTORY = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
AUTH = "auth.json"


def private_file(info):
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError("unsafe file")


def read_login():
    home = os.open("/source", DIRECTORY)
    directory = os.open(".codex", DIRECTORY, dir_fd=home)
    fd = os.open(AUTH, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, "rb") as source:
        private_file(os.fstat(fd))
        data = source.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("oversize")
    login = json.loads(data)
    if login.get("auth_mode", "chatgpt") != "chatgpt" or login.get("OPENAI_API_KEY"):
        raise ValueError("wrong login")
    tokens = login["tokens"]
    for key in ("id_token", "access_token", "refresh_token"):
        if not isinstance(tokens.get(key), str) or not tokens[key].strip():
            raise ValueError("incomplete login")
    return data


def verify(data):
    # Check the exact bytes to be installed, away from either bot's config.
    with tempfile.TemporaryDirectory(dir="/dev/shm") as home:
        with open(os.path.join(home, AUTH), "xb") as staged:
            staged.write(data)
        subprocess.run(
            ["/usr/local/bin/codex", "login", "status"],
            cwd=home, env={"HOME": home, "TMPDIR": home, "CODEX_HOME": home, "PATH": "/usr/local/bin:/usr/bin:/bin"},
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            check=True, timeout=8,
        )


def install(data):
    home = os.open("/home/bot", DIRECTORY)
    try:
        os.mkdir(".codex", 0o700, dir_fd=home)
    except FileExistsError:
        pass
    directory = os.open(".codex", DIRECTORY, dir_fd=home)
    try:
        private_file(os.stat(AUTH, dir_fd=directory, follow_symlinks=False))
    except FileNotFoundError:
        pass
    name = ".terminay-auth-" + secrets.token_hex(16)
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=directory)
    try:
        with os.fdopen(fd, "wb") as target:
            target.write(data)
            target.flush()
            os.fsync(target.fileno())
        os.replace(name, AUTH, src_dir_fd=directory, dst_dir_fd=directory)
    except BaseException:
        os.unlink(name, dir_fd=directory)
        raise


if __name__ == "__main__":
    os.umask(0o077)
    try:
        login = read_login()
        verify(login)
        install(login)
    except Exception:
        raise SystemExit(1) from None
