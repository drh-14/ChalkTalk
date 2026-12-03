# ChalkTalk deployment setups

- [Local development](local/README.md): independently bundled/external PostgreSQL and S3-compatible storage, with explicit Resend, SendGrid, or SES HTTPS email. See the guide for setup and startup.
- [Single-VM production](production): frontend, API, collaboration, and worker containers backed by Supabase PostgreSQL/Storage and Resend.
