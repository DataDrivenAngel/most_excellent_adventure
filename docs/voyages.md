# Private voyages

Choose **Multiplayer** to host or join from the game. Solo play needs no service. Everyone should use the same game revision.

## Start locally

With Node 22.13+ installed, run these commands from the repository root.

```sh
npm ci
npm run signal
```

In a second terminal run `python3 -m http.server 4173 --bind 127.0.0.1`. Open [Skylark](http://127.0.0.1:4173/) in two independent tabs.

1. In the first tab, choose **Multiplayer → Host voyage**. Copy the invitation or the 12-character code. Return to deck.
2. In another tab, enter a name, paste the code and choose **Connect**. Select a ship or **Start a new crew**, then **Board ship**. The first ship starts moored. New ships spawn in clear sky to the west of the start and can drift with the wind.
3. Press **E** to take the helm, **W** to cast off and **E** again to let another crew member steer. Walk, jump or grapple onto another ship. Your crew membership stays with your home ship. Press **R** to recover to that ship.
4. Use **Shipyard** at a dock. One crew member can edit at a time. The host validates the layout in another worker and checks the revision again on commit. If the ship has cast off, a repair changed the revision or an edit removes another player's footing, reopen the yard after resolving the conflict.
5. Open **Crew** for the roster and network diagnostics. Escape and Shipyard affect only your controls. The world keeps moving.

The host counts as player one. Above eight active players the host and each new arrival see a dismissible performance warning. There is no game setting that caps players, ships or crew size. A real device can still run out of bandwidth, CPU or connections.

The game remembers a random player ID and display name in localStorage for this browser and site. The voyage host receives this self-reported ID. It grants no permissions. Clearing site data resets the profile. Seat tokens stay in sessionStorage for the current tab.

Keep the host tab active. Closing or reloading it ends the voyage for everyone. A guest can reload and enter the same room within 60 seconds to reclaim their avatar in that tab. Deliberately leaving clears the credential. The helm becomes available on disconnect or two seconds without pilot input. Nobody automatically regains the helm on reconnect.

## Deploy signaling

The static site can stay on GitHub Pages. It needs a separate secure WebSocket endpoint for internet play. Run one instance of `server/signaling.mjs` behind a TLS proxy that forwards WebSocket upgrades to the root path. The service responds to `GET /health` with an empty 200. Rooms are in memory. The host registers again after a signaling restart. Established peer connections continue carrying gameplay while signaling is offline.

| Environment | Purpose |
| --- | --- |
| HOST, PORT | Default to 127.0.0.1 and 8787 |
| ORIGINS | Comma-separated allowed origins including scheme and port, without paths. Defaults allow localhost and 127.0.0.1 on port 4173. For Pages use `https://datadrivenangel.github.io` |
| STUN_URL | Optional STUN URI to discover public candidates |
| TURN_URL | Comma-separated TURN URIs, including TCP or TLS for restricted networks |
| TURN_SECRET | Shared secret for a TURN REST credentials provider. Keep it only on the server. The signaling service issues fresh one-hour credentials to both sides for each new connection |

Enter the same trusted WSS address in **Matchmaking service** on both devices. The invitation carries only the room code. The endpoint can be preconfigured in `src/lobby.js`. No public service is bundled. Without TURN some peers will fail to connect. A TURN relay carries encrypted gameplay and can incur bandwidth charges. Roll back the client by restoring the previous static build and stop signaling to prevent new joins.

## Trust and resource limits

This mode assumes trusted hosts. A host can inspect or change the whole voyage. A guest sends inputs and requests. The host assigns identities, resolves targets against its own geometry, advances time and owns all shared state. Peers may learn each other's public IP addresses. A room code is an invitation, so share it privately. The signaling service is trusted to route offers to the right host.

The WebSocket listener uses origin checks, heartbeat cleanup, a five-second registration deadline, a 64 KiB payload ceiling, no compression, and bounded message and upgrade rates. The per-address budget applies to new negotiations over time. Multiple people behind one router can join. For public deployment add access control at the proxy, configure TURN quotas and restrict relay destinations. Origin checks alone cannot prevent strangers with their own clients from creating rooms and consuming TURN credentials.

The host worker creates 32-byte random reclaim tokens using Web Crypto. Tokens rotate on reclaim. The host accepts the previous token until the guest confirms storage or the seat expires. Only the guest receives its own token via the encrypted control channel. Credentials and peer records stay outside simulation state. Do not log SDP, ICE candidates or credentials. The worker accepts at most 30 pending movement inputs per peer, processes one per tick and rejects stale sequences. A congested receiver skips motion updates. Its reliable queue is bounded independently.

## Where to look

- `src/sim.js` shares the ship and passenger phases between solo and multiplayer. `src/world.js` steps each ship once, resolves swept collider contacts with `src/ship-contact.js`, then moves passengers. One ship represents each crew. A player's physical frame can differ from their crew.
- `src/net/session.js` runs inside `host-worker.js` at 60 Hz. The host's own inputs follow the same command path. `commands.js` handles interaction permissions, grapple rays, helm changes and edits. The host checks surface grapples against physics colliders, so a purely decorative edge can miss.
- `transport.js` and `rtc.js` set up one peer connection per guest. Reliable ordered control messages carry the join baseline and later changes. Unordered motion packets allow zero retries. Players send recent inputs in overlapping batches. The host sends absolute poses at up to 20 Hz, using 10 and 2 Hz for distant ships. Baselines include every ship. Traffic can still grow quadratically in a crowd.
- `snapshot.js` restores vectors and ladder identity. `playout.js` adapts the timing strategy from [Breakout f66ba8d](https://github.com/DataDrivenAngel/breakout/blob/f66ba8d2e211a2b19d16776e320a8e2e72aa4763/src/client/playout.js). `prediction.js` replays unacknowledged local commands. Passenger poses use the ship's interpolated frame. Cross-ship grapple transfers wait for the host.
- `src/lobby.js` and `src/world-view.js` connect the game UI to the session. There is no host migration, durable world storage, matchmaking directory or dedicated simulation service.

## Verification

Run `npm run check` for deterministic tests including simultaneous activation, attachment, collision episodes, input sequencing, packet loss, crew permissions, signaling isolation and reclaim. With both local servers running, run the following from another terminal. Set CHROME to a Chromium executable if it is outside /usr/bin/chromium. SIGNAL_URL overrides the local endpoint for tests.

```sh
npm run test:peers
npm run bench:peers -- 9 1 10
npm run bench:peers -- 16 4 60
npm run bench:peers -- 32 8 900
ICE_POLICY=relay npm run bench:peers -- 33 8 60
```

The smoke test opens two rendered Chromium clients. The benchmark uses one Chromium page with a host worker and real WebRTC clients sharing a CPU. Arguments are players, ships and seconds after the last join. The relay test needs TURN. Check active counts, warnings, dropped ticks, worker timings and upload. The reported upload counts application payloads. Browser and relay overhead add more.

Before public rollout, compare separate networks with and without TURN. Concentrate crews at the same dock, refit while another player joins, leave a host tab in the background, disconnect signaling during flight and restart it. Record the browser, network, hardware and correction distances. Treat 16 and 32 players as test scenarios. Capacity varies by host and workload.
