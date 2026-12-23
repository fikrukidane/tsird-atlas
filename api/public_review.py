"""Read-only public review snapshot, independent of operational releases."""
import hashlib
import json
from pathlib import Path

from fastapi import HTTPException, Response

ROOT = Path('/data/public-review/evidence-9b4b786efc72')
HASHES = json.loads(Path(__file__).with_name('review-hashes.json').read_text())


def install(app):
    @app.get('/drought/public/trends/evidence-9b4b786efc72/{asset}')
    def review_asset(asset: str):
        if asset not in HASHES:
            raise HTTPException(404, 'Unknown review asset')
        path = ROOT / asset
        try:
            if path.is_symlink() or path.stat().st_size > 8_000_000:
                raise OSError
            data = path.read_bytes()
        except OSError:
            raise HTTPException(503, 'Review evidence unavailable') from None
        if hashlib.sha256(data).hexdigest() != HASHES[asset]:
            raise HTTPException(503, 'Review evidence integrity check failed')
        return Response(data, media_type='application/json', headers={
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
        })
