# LAN reverse proxy and DNS

This stack serves the local names `lights.home`, `iotrains.home`, and
`emqx.home` through Caddy and resolves them with CoreDNS. CoreDNS forwards all
other DNS queries to `192.168.0.1`.

## Configure and start

1. Reserve a stable LAN IP for the Raspberry Pi in the router. Find its current
   address with `hostname -I`.
2. Copy `.env.example` to `.env` and replace `PI_LAN_IP` with that address.
3. Replace the example address in `coredns/hosts` with the same Pi address.
4. Ensure the Pi's ports 53 and 80 are available. Phoscon should be published
   on host port 8080 (for example, `8080:80`).
5. From this directory, start the services:

   ```sh
   docker compose up -d
   ```

Configure the router's DHCP/DNS settings to give clients the Pi's IP as their
DNS server. If the router cannot advertise a custom DNS server, configure the
DNS server address on each client. Renew the client's DHCP lease or reconnect
after changing DNS settings.

The proxy routes HTTP requests to host ports 8080 (Phoscon), 3001 (IoTrains
web UI), and 18083 (EMQX dashboard). The DNS records all resolve to the Pi.
This configuration is HTTP-only; it does not configure HTTPS.
