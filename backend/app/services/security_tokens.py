import base64
import hashlib
import hmac
import secrets
import struct
import time


def _derive_encryption_key(master_secret: str) -> bytes:
    return hashlib.pbkdf2_hmac(
        "sha256",
        master_secret.encode("utf-8"),
        b"claimguard-totp-key-v1",
        10_000,
        dklen=32,
    )


def encrypt_secret(plaintext: str, master_secret: str) -> str:
    """Authenticated stream cipher envelope (HMAC-SHA256 CTR-like) using stdlib only."""
    key = _derive_encryption_key(master_secret)
    nonce = secrets.token_bytes(16)
    data = plaintext.encode("utf-8")
    pad = bytearray()
    counter = 0
    while len(pad) < len(data):
        pad.extend(hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest())
        counter += 1
    cipher = bytes(b ^ p for b, p in zip(data, pad, strict=False))
    tag = hmac.new(key, b"tag:" + nonce + cipher, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(nonce + tag + cipher).decode("ascii")


def decrypt_secret(envelope: str, master_secret: str) -> str:
    raw = base64.urlsafe_b64decode(envelope.encode("ascii"))
    if len(raw) < 48:
        raise ValueError("Invalid encrypted secret envelope.")
    nonce = raw[:16]
    tag = raw[16:48]
    cipher = raw[48:]
    key = _derive_encryption_key(master_secret)
    expected = hmac.new(key, b"tag:" + nonce + cipher, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected):
        raise ValueError("Encrypted secret integrity check failed.")
    pad = bytearray()
    counter = 0
    while len(pad) < len(cipher):
        pad.extend(hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest())
        counter += 1
    plain = bytes(b ^ p for b, p in zip(cipher, pad, strict=False))
    return plain.decode("utf-8")


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def compute_totp(secret_b32: str, *, for_time: int | None = None, step: int = 30, digits: int = 6) -> str:
    padded = secret_b32.strip().upper().replace(" ", "")
    padded += "=" * ((8 - len(padded) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    counter = int((for_time if for_time is not None else time.time()) // step)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return str(code_int).zfill(digits)


def verify_totp(secret_b32: str, code: str, *, window: int = 1, step: int = 30) -> bool:
    cleaned = code.strip().replace(" ", "")
    if not cleaned.isdigit() or len(cleaned) != 6:
        return False
    now = int(time.time())
    for delta in range(-window, window + 1):
        candidate = compute_totp(secret_b32, for_time=now + delta * step, step=step)
        if hmac.compare_digest(candidate, cleaned):
            return True
    return False


def build_otpauth_uri(secret_b32: str, email: str, issuer: str = "ClaimGuard") -> str:
    from urllib.parse import quote

    label = quote(f"{issuer}:{email}")
    return f"otpauth://totp/{label}?secret={secret_b32}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def generate_recovery_codes(count: int = 8) -> tuple[list[str], list[str]]:
    raw_codes: list[str] = []
    hashes: list[str] = []
    for _ in range(count):
        code = f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
        raw_codes.append(code)
        hashes.append(hashlib.sha256(code.encode("utf-8")).hexdigest())
    return raw_codes, hashes


def consume_recovery_code(code: str, stored_hashes: list[str]) -> tuple[bool, list[str]]:
    digest = hashlib.sha256(code.strip().upper().encode("utf-8")).hexdigest()
    for idx, stored in enumerate(stored_hashes):
        if hmac.compare_digest(stored, digest):
            remaining = stored_hashes[:idx] + stored_hashes[idx + 1 :]
            return True, remaining
    return False, stored_hashes


def verify_hmac_signature(payload: bytes, signature: str | None, secret: str) -> bool:
    """Constant-time HMAC-SHA256 webhook signature verification."""
    if not secret or not signature:
        return False
    provided = signature.strip()
    if provided.startswith("sha256="):
        provided = provided[7:]
    expected = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, provided)
