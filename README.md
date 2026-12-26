# VOID BREACH

Third-person looter-shooter. Year 2172. Earth is ash after the Shade tore a Void Gate under New Meridian. You are Vanguard-7.

**Level 01 — Ashfall Gate** is playable now: exo-suit gunplay, Diablo-style loot, a Gears-weight dodge, and a Harbinger fight at the rift.

## Play

Open the deployed app. **Deploy** drops you into the plaza.

| Input | Action |
| --- | --- |
| WASD / left stick | Move |
| Mouse / right drag | Aim |
| Click / Fire | Shoot |
| Right mouse / Ctrl / LT | Aim down sights |
| Shift | Sprint |
| Space | Dodge roll (i-frames) |
| R | Reload |
| 1 / 2 / 3 / scroll | AR / shotgun / SMG |
| Q | Frag |
| E | Overdrive |
| F | Chainsaw cleave |
| M | Mute |
| Esc | Hold (sensitivity + graphics quality) |

Clear packs, pick up colored drops, push the boulevard → overpass → atrium → Void Gate.

- **Sectors** — a void barrier seals each sector until its pack is dead.
- **Gunplay** — every weapon keeps its own magazine and reserve; shots bloom with sustained fire and movement, and tighten when aiming. Headshots crit.
- **Loot** — drops roll a rarity and affixes; a better gun is equipped automatically, a worse one is salvaged for scrap.
- **The Shade** — husks lunge, stalkers charge a telegraphed bolt, brutes slam and bull-rush, and the Harbinger sweeps a beam, fires bolt volleys, novas and calls reinforcements. Every attack has a tell; cover and the roll beat them.
- **Hazards** — red drums explode (and chain) when shot or caught in a blast.

## Mobile

The game is a PWA. On Android Chrome: menu → **Install app** / Add to Home Screen.

A sideloadable Android APK (WebView wrapper around the live game) is built from GitHub Actions on `main`. Grab it from [Releases](https://github.com/machine10101-vibes/void-breach/releases).

## Stack

Three.js (WebGL), TanStack Start, React 19. Characters, weapons, and the Shade are real 3D meshes — not sprites.

Everything in `src/game` is procedural: `textures.ts` paints the facade, armour and decal maps, `materials.ts` builds the PBR set and the street shader, `world.ts` assembles the district, `characters.ts` / `weapons.ts` build and animate the rigs, `fx.ts` + `particles.ts` handle effects, and `engine.ts` runs the simulation. Rendering has three quality tiers (ambient occlusion, bloom, MSAA and shadow resolution scale with the tier); **Auto** steps down if the frame rate drops.

## Repo

Source: this repository. More levels next.
