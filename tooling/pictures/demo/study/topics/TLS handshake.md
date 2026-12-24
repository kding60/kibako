---
kibako: topic
area: networking
important: true
familiarity: 2
---
## In short

Before a browser and a site talk in private, they agree on a secret key, and the site proves who it is.

## Details

In TLS 1.3 it takes one round trip:

1. The browser says hello, with the ciphers it knows and its half of a key exchange.
2. The site answers with its own half, its certificate, and a signature that proves the certificate is its own.
3. Both work out the same key from the two halves. The browser checks the certificate and starts sending.

The key itself never crosses the network.

## Follow-ups

- Why is a stolen certificate key no use for reading old traffic?
- What does the browser check in a certificate?

## Review

- [ ] Draw it from memory (due 2027-01-05)
