# Survive the frost - The Last Shelter

Offline WebGL edition with height-based jumping and a frozen lake hazard.

## Run
Open `index.html` in a WebGL-enabled Chrome or Edge browser. No external dependencies or internet access are required.

Choose **WATCH STORY** for the 16-second animated opening. Play begins automatically when the story ends. Press **Esc** to skip the opening or use **BEGIN SURVIVAL** on the menu to start directly. During play, **Esc** pauses and resumes.

## Jumping across a low obstacle

1. Approach a rock, wooden crate, frozen scrap pile or fuel barrel. Release the movement keys and tap **Space** once beside it. The game looks for a clear landing on the other side within the map.
2. To steer the jump yourself, hold a direction key before or during the jump. You can release it above an obstacle to land on top. Walk off the edge to return to the snow.
3. Away from low obstacles, Space jumps in place. Trees, walls, the generator and the truck remain solid. A jump does not collect a resource. Use E or the on-screen button for that.

In section 09 of `game.js`, `obstacleHeight` reports the height beneath the player's footprint. The collision check compares this value with the feet. `nearbyLanding` looks for a clear destination when the gap is at most 0.45 world units. `advanceVault` moves the player during the part of the jump above the obstacle. `updateHeight` handles gravity, landing and stepping off a raised object.

## Code organization
- `engine.js`: vector math (`V`), transformation matrices (`M`), WebGL shaders, meshes, textures, drawing, camera projection.
- `story.js`: animates the truck, survivor and camera with the game renderer and draws the opening captions.
- `game.js`: game settings, resource modeling, world creation, mission logic, interaction, survival, collision, animation, HUD, minimap, and input events. Numbered English comments mark the sections.
- `index.html`: opening mission sequence and game interface.
- `style.css`: visual styling.

## Main functions
| Function | Responsibility |
|---|---|
| `makeWorld()` | Build the 3D environment and place resources. |
| `start()` / `reset()` | Start or restart the expedition. |
| `actionList()` / `wanted()` | Determine available activities and the next objective. |
| `requestWork()` / `finish()` | Start and complete an interaction. |
| `update(dt)` | Update movement, survival and activity progress. |
| `drawPlayer()` / `drawCamp()` | Draw the character and animate the camp. |
| `render()` | Render the 3D scene with the dynamic camera. |
| `renderLabels()` / `updateHUD()` | Show requirements, status and progress. |
| `drawMap()` | Draw the minimap. |

The source files are formatted for readability. Embedded HTML and GLSL strings retain their original content.

## Frozen lake hazard
The blue pond is an elliptical cold zone. Frost (remaining warmth) drains at 3 times the ordinary rate while inside the lake; cold-related health damage is doubled below 22% Frost. Leaving the lake restores normal rates. Recovery at the fire and shelter is unchanged. `FROZEN_LAKE` stores the zone geometry and multipliers; `isOnFrozenLake()` detects the zone and `updateSurvival(dt)` applies the rates. The HUD displays an extreme-cold warning on the lake.

## Campfire lighting

Gather 4 wood and 3 stone, return to the marked fire pit, press E and wait 1.5 seconds. Drag the camera and zoom in to see the snow, stones and coat light up. The gold target ring disappears when the fire catches.

- `game.js` sets the light at `[camp.x, 1.05, camp.z]`. The renderer receives zero intensity before ignition. After ignition, `fireIntensity(t)` varies the brightness with two sine waves.
- `engine.js` passes `uFirePos` and `uFire` to the GLSL fragment shader before drawing the world. The shader uses world position, surface orientation and a squared falloff that reaches zero at 4 units. The flame cones keep their own glow.
- `updateSurvival(dt)` uses a separate horizontal radius of 3 units for warmth. The visual effect does not change resource costs, health, jumping or the mission order.
