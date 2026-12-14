"""Minimal Meta Graph API client (stdlib only).

Auth: in the Claude cloud environment the network proxy injects the Meta token
for graph.facebook.com, so a placeholder bearer is sent. Locally, set
META_ACCESS_TOKEN.
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request


class MetaError(RuntimeError):
    pass


class Meta:
    def __init__(self, version):
        self.base = f"https://graph.facebook.com/{version}/"
        self.token = os.environ.get("META_ACCESS_TOKEN", "proxy-injected")

    def _call(self, method, path, params=None):
        params = {k: (json.dumps(v) if isinstance(v, (dict, list)) else v)
                  for k, v in (params or {}).items()}
        url = self.base + path.lstrip("/")
        data = None
        if method == "GET":
            if params:
                url += "?" + urllib.parse.urlencode(params)
        else:
            data = urllib.parse.urlencode(params).encode()
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={"Authorization": f"Bearer {self.token}"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")
            try:
                err = json.loads(body).get("error", {})
                msg = f"{err.get('message')} (code {err.get('code')}, subcode {err.get('error_subcode')})"
            except ValueError:
                msg = body[:300]
            raise MetaError(f"{method} {path}: HTTP {e.code}: {msg}") from None

    def get(self, path, **params):
        return self._call("GET", path, params)

    def post(self, path, **params):
        return self._call("POST", path, params)

    def get_all(self, path, limit=500, **params):
        """Follow cursor paging until `limit` rows."""
        rows, after = [], None
        while len(rows) < limit:
            q = dict(params, limit=min(100, limit - len(rows)))
            if after:
                q["after"] = after
            res = self.get(path, **q)
            rows += res.get("data", [])
            after = res.get("paging", {}).get("cursors", {}).get("after")
            if not after or not res.get("paging", {}).get("next"):
                break
        return rows
