# Fir3trap LND Dashboard

A private browser dashboard for monitoring and unlocking an LND wallet.

## Features

- Password-protected dashboard login
- LND status, Bitcoin synchronization, peers, channels, and Lightning balances
- Wallet unlock through the LND REST API
- Signed HttpOnly sessions and CSRF protection
- Rate limiting for wallet-unlock attempts
- Wallet passwords are not stored

## Configuration

Set these variables in the deployment environment:

- `DASHBOARD_PASSWORD`: dashboard login password
- `SESSION_SECRET`: long random secret used to sign sessions
- `LND_REST_URL`: LND REST endpoint (default: `https://lnd:8080`)
- `LND_CERT_FILE`: path to the LND TLS certificate (default: `/lnd/tls.cert`)
- `LND_MACAROON_FILE`: path to the LND admin macaroon (default: mainnet admin macaroon path)

Mount the LND TLS certificate and macaroon read-only into the container. Never commit real environment files, macaroons, TLS private keys, wallet seeds, or wallet passwords.

## Run

Build the image from this directory and run it with the required environment variables and read-only mounts for LND credentials. The app listens on port `8088` by default. Keep it behind a trusted reverse proxy or expose it only on a trusted private network.

## Password helper

`set-password.sh` updates `DASHBOARD_PASSWORD` in the deployment's `.env` file without echoing the entered password. Its optional `APP_DIR`, `COMPOSE_DIR`, and `COMPOSE_SERVICE` variables allow adapting it to a deployment layout.
