"""Single-password dashboard login with signed, expiring session cookies and a login rate limit."""
import hashlib, hmac, secrets, time


class Auth:
    def __init__(self, password=None, secret=None, ttl=8 * 3600):
        self.password, self.ttl = password or None, ttl
        self.secret = (secret or secrets.token_hex(32)).encode()

    @property
    def enabled(self):
        return bool(self.password)

    def check_password(self, given):
        a = hashlib.sha256((given or "").encode()).digest()
        b = hashlib.sha256((self.password or "").encode()).digest()
        return bool(self.password) and hmac.compare_digest(a, b)

    def _sig(self, exp):
        return hmac.new(self.secret, str(exp).encode(), hashlib.sha256).hexdigest()

    def make_token(self, now=None):
        exp = int((now or time.time()) + self.ttl)
        return f"{exp}.{self._sig(exp)}"

    def valid_token(self, token, now=None):
        try:
            exp, sig = (token or "").split(".", 1)
            return int(exp) > (now or time.time()) and hmac.compare_digest(sig, self._sig(int(exp)))
        except ValueError:
            return False


class RateLimiter:
    def __init__(self, max_fail=5, window=300):
        self.max_fail, self.window, self.fails = max_fail, window, {}

    def _recent(self, key, now):
        self.fails[key] = [t for t in self.fails.get(key, []) if now - t < self.window]
        return self.fails[key]

    def blocked(self, key, now=None):
        return len(self._recent(key, now or time.time())) >= self.max_fail

    def fail(self, key, now=None):
        self._recent(key, now or time.time()).append(now or time.time())

    def reset(self, key):
        self.fails.pop(key, None)
