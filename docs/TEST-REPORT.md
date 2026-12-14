# Lumin Speedtest v1.2.4 - report

- Baseline v1.2.3 ZIP. Speedtest engine, profiles, mobile CSS and Vercel configuration unchanged.
- Default public-IP lookup uses IPWhois without a token. Configured IPinfo token still takes precedence. No retry or cross-service failover; public IP and server remain independently visible.
- Provider card remains visible before lookup, on success, and on failure.
- Build passed. Node automated suite: 147 passed, 0 failed, 0 skipped (145 baseline tests, including updated expectations, plus 2 additional tests). Mocked tokenless success, IPv6 canonicalization, mismatched IP, rate limit, and unsuccessful payload handling tested.
- Browser suite syntax checked. No new browser rendering or live mobile test run. External API calls could not be verified from development environment because DNS/network access is restricted. Production deployment not performed.
- IPWhois documents a free daily limit of 1000 requests per calling IP and no SLA; Vercel shared egress may affect availability. See README for privacy and usage limitations.
