# Security

Report a vulnerability privately to manoj@theramify.in or WhatsApp +91 80736 69684. Please don't open a public issue.

Built-in protections: tenant isolation by `centre_id` (tested), bcrypt passwords, revocable http-only sessions, login rate limiting, CSRF origin check, parameterised SQL, output escaping, encrypted WhatsApp tokens, CloudFront-only origin, private encrypted database, no SSH (Session Manager only), secrets in AWS Secrets Manager, data in India, export and delete-on-request (DPDP).
