// UTSAV MUSIC ENGINE (browser). Ye file gaane NAHI rakhti, sirf unhe bajana jaanti hai.
// Gaane ka data build ke waqt neeche TRACKS mein bhar diya jata hai (music-library/tracks.mjs se).
// Koi network call nahi, koi bahar ki file nahi: sab kuch Web Audio se browser khud banata hai.
//
// Template ka JS aise use karta hai:
//     window.UtsavMusic.play("lofi-cake");   // user ke tap par (browser ki shart)
//     window.UtsavMusic.stop();
// Agar gaane ka naam yahan nahi mila, to assets/music/<naam>.mp3 file bajane ki koshish hoti hai
// (isse baad mein asli MP3 daalna aasaan rehta hai).
(function (w) {
  "use strict";

  // TRACKS build script bharta hai. Format: id -> { b: bpm, l: [ { i: instrument, v: volume, n: "notes" } ] }
  var TRACKS = {"music-box":{"b":115,"l":[{"i":"box","v":1,"n":"G4:.75 G4:.25 A4 G4 C5 B4:2 G4:.75 G4:.25 A4 G4 D5 C5:2 G4:.75 G4:.25 G5 E5 C5 B4 A4 F5:.75 F5:.25 E5 C5 D5 C5:2 r:2"}]},"twinkle-star":{"b":96,"l":[{"i":"box","v":0.9,"n":"C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2 G4 G4 F4 F4 E4 E4 D4:2 G4 G4 F4 F4 E4 E4 D4:2 C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2"},{"i":"bass","v":0.5,"n":"C3:4 F3:2 C3:2 F3:4 G3:2 C3:2 C3:4 G2:4 C3:4 G2:4 C3:4 F3:2 C3:2 F3:4 G3:2 C3:2"}]},"ode-to-joy":{"b":104,"l":[{"i":"piano","v":0.9,"n":"E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:.5 D4:2 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:.5 C4:2 D4 D4 E4 C4 D4 E4:.5 F4:.5 E4 C4 D4 E4:.5 F4:.5 E4 D4 C4 D4 G3:2 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:.5 C4:2"},{"i":"bass","v":0.5,"n":"C3:4 G2:4 C3:4 G2:4 C3:4 G2:4 C3:4 G2:4 G2:4 G2:4 G2:4 C3:4 C3:4 G2:4 C3:4 G2:4"}]},"fur-elise":{"b":112,"l":[{"i":"piano","v":0.9,"n":"E5:.5 D#5:.5 E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 A4:1 r:.5 C4:.5 E4:.5 A4:.5 B4:1 r:.5 E4:.5 G#4:.5 B4:.5 C5:1 r:.5 E5:.5 D#5:.5 E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 A4:1 r:.5 C4:.5 E4:.5 A4:.5 B4:1 r:.5 E4:.5 C5:.5 B4:.5 A4:2 r:1 r:1.5"}]},"canon-garden":{"b":80,"l":[{"i":"piano","v":0.85,"n":"F#5:2 E5:2 D5:2 C#5:2 B4:2 A4:2 B4:2 C#5:2 D5 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4 D4:0.5 F#4:0.5 A4:0.5 F#4:0.5 E4:0.5 A4:0.5 C#5:0.5 A4:0.5 D4:0.5 F#4:0.5 B4:0.5 F#4:0.5 C#4:0.5 F#4:0.5 A4:0.5 F#4:0.5 D4:0.5 G4:0.5 B4:0.5 G4:0.5 D4:0.5 F#4:0.5 A4:0.5 F#4:0.5 D4:0.5 G4:0.5 B4:0.5 G4:0.5 E4:0.5 A4:0.5 C#5:0.5 A4:0.5"},{"i":"bass","v":0.55,"n":"D3:2 A2:2 B2:2 F#2:2 G2:2 D3:2 G2:2 A2:2 D3:2 A2:2 B2:2 F#2:2 G2:2 D3:2 G2:2 A2:2 D3:2 A2:2 B2:2 F#2:2 G2:2 D3:2 G2:2 A2:2"}]},"greensleeves-gold":{"b":100,"l":[{"i":"pluck","v":0.85,"n":"A4 C5:2 D5 E5:1.5 F5:.5 E5 D5:2 B4 G4:1.5 A4:.5 B4 C5:2 A4 A4:1.5 G#4:.5 A4 B4:2 G#4 E4:2 A4 C5:2 D5 E5:1.5 F5:.5 E5 D5:2 B4 G4:1.5 A4:.5 B4 C5:1.5 B4:.5 A4 G#4:1.5 F#4:.5 G#4 A4:3"},{"i":"bass","v":0.55,"n":"r:1 A2:3 A2:3 G2:3 G2:3 A2:3 A2:3 E2:3 E2:3 A2:3 A2:3 G2:3 G2:3 A2:3 E2:3 A2:3"}]},"minuet-grace":{"b":112,"l":[{"i":"piano","v":0.9,"n":"D5:1 G4:.5 A4:.5 B4:.5 C5:.5 D5:1 G4:1 G4:1 E5:1 C5:.5 D5:.5 E5:.5 F#5:.5 G5:1 G4:1 G4:1 C5:1 D5:.5 C5:.5 B4:.5 A4:.5 B4:1 C5:.5 B4:.5 A4:.5 G4:.5 F#4:1 G4:.5 A4:.5 B4:.5 G4:.5 G4:3"},{"i":"bass","v":0.5,"n":"G2:3 G2:3 C3:3 G2:3 A2:3 G2:3 D3:3 G2:3"}]},"little-lamb":{"b":110,"l":[{"i":"marimba","v":0.95,"n":"E4 D4 C4 D4 E4 E4 E4:2 D4 D4 D4:2 E4 G4 G4:2 E4 D4 C4 D4 E4 E4 E4 E4 D4 D4 E4 D4 C4:4"},{"i":"bass","v":0.5,"n":"C3:4 C3:4 G2:4 C3:4 C3:4 C3:4 G2:4 C3:4"}]},"brother-john":{"b":108,"l":[{"i":"bell","v":0.7,"n":"C4 D4 E4 C4 C4 D4 E4 C4 E4 F4 G4:2 E4 F4 G4:2 G4:.5 A4:.5 G4:.5 F4:.5 E4 C4 G4:.5 A4:.5 G4:.5 F4:.5 E4 C4 C4 G3 C4:2 C4 G3 C4:2"},{"i":"bass","v":0.45,"n":"C3:4 C3:4 C3:4 C3:4 C3:4 C3:4 G2:4 C3:4"}]},"row-row-sail":{"b":112,"l":[{"i":"marimba","v":0.95,"n":"C4:1.5 C4:1.5 C4:1 D4:.5 E4:1.5 E4:1 D4:.5 E4:1 F4:.5 G4:3 C5:.5 C5:.5 C5:.5 G4:.5 G4:.5 G4:.5 E4:.5 E4:.5 E4:.5 C4:.5 C4:.5 C4:.5 G4:1 F4:.5 E4:1 D4:.5 C4:3"},{"i":"bass","v":0.5,"n":"C3:3 C3:3 C3:3 C3:3 C3:3 C3:3 G2:3 C3:3"}]},"soft-piano":{"b":72,"l":[{"i":"piano","v":0.85,"n":"E5:1.5 D5:.5 C5:2 C5:1 E5:1 A4:2 A4:1.5 C5:.5 F5:2 D5:1 B4:1 G4:2"},{"i":"piano","v":0.5,"n":"C3:0.5 G3:0.5 E4:0.5 G3:0.5 C3:0.5 G3:0.5 E4:0.5 G3:0.5 A2:0.5 E3:0.5 C4:0.5 E3:0.5 A2:0.5 E3:0.5 C4:0.5 E3:0.5 F2:0.5 C3:0.5 A3:0.5 C3:0.5 F2:0.5 C3:0.5 A3:0.5 C3:0.5 G2:0.5 D3:0.5 B3:0.5 D3:0.5 G2:0.5 D3:0.5 B3:0.5 D3:0.5"}]},"sunrise-glow":{"b":76,"l":[{"i":"bell","v":0.75,"n":"E5:1.5 G5:.5 E5:2 D5:1.5 B4:.5 G4:2 C5:1.5 E5:.5 A4:2 A4:1 C5:1 F5:2"},{"i":"pad","v":0.5,"n":"C3+G3+E4:4 G2+D3+B3:4 A2+E3+C4:4 F2+C3+A3:4"},{"i":"piano","v":0.35,"n":"C4:0.5 E4:0.5 G4:0.5 E4:0.5 C4:0.5 E4:0.5 G4:0.5 E4:0.5 B3:0.5 D4:0.5 G4:0.5 D4:0.5 B3:0.5 D4:0.5 G4:0.5 D4:0.5 C4:0.5 E4:0.5 A4:0.5 E4:0.5 C4:0.5 E4:0.5 A4:0.5 E4:0.5 C4:0.5 F4:0.5 A4:0.5 F4:0.5 C4:0.5 F4:0.5 A4:0.5 F4:0.5"}]},"golden-hour":{"b":92,"l":[{"i":"flute","v":0.8,"n":"B4:1 D5:1 G5:2 F#5:1.5 E5:.5 D5:2 E5:1 G5:1 B4:2 C5:1 E5:1 G4:2 D5:1 B4:1 G4:2 A4:1 D5:1 F#5:2 G4:1 B4:1 E5:2 E5:1.5 D5:.5 C5:2"},{"i":"pluck","v":0.55,"n":"G3:0.5 D4:0.5 B3:0.5 D4:0.5 G3:0.5 D4:0.5 B3:0.5 D4:0.5 F#3:0.5 D4:0.5 A3:0.5 D4:0.5 F#3:0.5 D4:0.5 A3:0.5 D4:0.5 E3:0.5 B3:0.5 G3:0.5 B3:0.5 E3:0.5 B3:0.5 G3:0.5 B3:0.5 E3:0.5 C4:0.5 G3:0.5 C4:0.5 E3:0.5 C4:0.5 G3:0.5 C4:0.5 G3:0.5 D4:0.5 B3:0.5 D4:0.5 G3:0.5 D4:0.5 B3:0.5 D4:0.5 F#3:0.5 D4:0.5 A3:0.5 D4:0.5 F#3:0.5 D4:0.5 A3:0.5 D4:0.5 E3:0.5 B3:0.5 G3:0.5 B3:0.5 E3:0.5 B3:0.5 G3:0.5 B3:0.5 E3:0.5 C4:0.5 G3:0.5 C4:0.5 E3:0.5 C4:0.5 G3:0.5 C4:0.5"},{"i":"bass","v":0.5,"n":"G2:4 D3:4 E2:4 C3:4 G2:4 D3:4 E2:4 C3:4"}]},"lofi-cake":{"b":76,"l":[{"i":"piano","v":0.55,"n":"D3+F3+A3+C4:1.5 r:.5 D3+F3+A3+C4:1 r:1 G2+B2+D3+F3:1.5 r:.5 G2+B2+D3+F3:1 r:1 C3+E3+G3+B3:1.5 r:.5 C3+E3+G3+B3:1 r:1 A2+C3+E3+G3:1.5 r:.5 A2+C3+E3+G3:1 r:1"},{"i":"piano","v":0.7,"n":"F4:1 A4:1 C5:1.5 r:.5 B4:1 D5:1 G4:2 E5:1.5 D5:.5 B4:2 C5:1 E5:1 A4:2"},{"i":"bass","v":0.55,"n":"D2:2 D2:2 G2:2 G2:2 C3:2 C3:2 A2:2 A2:2"},{"i":"perc","v":0.5,"n":"k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5"}]},"party-pop":{"b":124,"l":[{"i":"marimba","v":0.9,"n":"E5:.5 E5:.5 r:.5 E5:.5 G5:1 E5:1 D5:.5 D5:.5 r:.5 D5:.5 B4:1 G4:1 C5:.5 C5:.5 r:.5 C5:.5 E5:1 A4:1 A4:.5 A4:.5 r:.5 C5:.5 F5:2"},{"i":"bass","v":0.65,"n":"C3:1 C3:1 C3:1 C4:1 G2:1 G2:1 G2:1 G3:1 A2:1 A2:1 A2:1 A3:1 F2:1 F2:1 F2:1 F3:1"},{"i":"pluck","v":0.4,"n":"r:.5 C4+E4+G4:0.5 r:.5 C4+E4+G4:0.5 r:.5 C4+E4+G4:0.5 r:.5 C4+E4+G4:0.5 r:.5 B3+D4+G4:0.5 r:.5 B3+D4+G4:0.5 r:.5 B3+D4+G4:0.5 r:.5 B3+D4+G4:0.5 r:.5 C4+E4+A4:0.5 r:.5 C4+E4+A4:0.5 r:.5 C4+E4+A4:0.5 r:.5 C4+E4+A4:0.5 r:.5 C4+F4+A4:0.5 r:.5 C4+F4+A4:0.5 r:.5 C4+F4+A4:0.5 r:.5 C4+F4+A4:0.5"},{"i":"perc","v":0.7,"n":"k:1 h:.5 h:.5 s:1 h:.5 c:.5 k:1 h:.5 h:.5 s:1 h:.5 c:.5 k:1 h:.5 h:.5 s:1 h:.5 c:.5 k:1 h:.5 h:.5 s:1 h:.5 c:.5"}]},"sparkle-bells":{"b":100,"l":[{"i":"bell","v":0.7,"n":"C5:0.5 E5:0.5 G5:0.5 E5:0.5 A5:0.5 G5:0.5 E5:0.5 D5:0.5 E5:0.5 G5:0.5 A5:0.5 G5:0.5 E5:0.5 D5:0.5 C5:0.5 D5:0.5 G5:0.5 A5:0.5 G5:0.5 E5:0.5 D5:0.5 E5:0.5 G5:0.5 A5:0.5 A5:0.5 G5:0.5 E5:0.5 D5:0.5 C5:2"},{"i":"pad","v":0.4,"n":"C3+G3+E4:4 A2+E3+C4:4 F2+C3+A3:4 G2+D3+B3:4"}]},"dreamy-night":{"b":60,"l":[{"i":"pad","v":0.6,"n":"A2+E3+A3+C4:8 F2+C3+F3+A3:8 C3+G3+C4+E4:8 G2+D3+G3+B3:8"},{"i":"bell","v":0.55,"n":"E5:3 D5:1 C5:4 A4:3 C5:1 F5:4 G5:3 E5:1 C5:4 D5:3 B4:1 G4:4"}]},"love-waltz":{"b":112,"l":[{"i":"flute","v":0.8,"n":"F#5:2 E5:1 E5:2 C#5:1 D5:2 F#5:1 C#5:2 A4:1 B4:2 D5:1 A4:2 F#4:1 B4:1 D5:1 G5:1 E5:3"},{"i":"piano","v":0.6,"n":"D3:1 F#3+A3+D4:1 F#3+A3+D4:1 A2:1 C#3+E3+A3:1 C#3+E3+A3:1 B2:1 D3+F#3+B3:1 D3+F#3+B3:1 F#2:1 A2+C#3+F#3:1 A2+C#3+F#3:1 G2:1 B2+D3+G3:1 B2+D3+G3:1 D3:1 F#3+A3+D4:1 F#3+A3+D4:1 G2:1 B2+D3+G3:1 B2+D3+G3:1 A2:1 C#3+E3+A3:1 C#3+E3+A3:1"}]},"first-dance":{"b":68,"l":[{"i":"piano","v":0.85,"n":"A4:1.5 C5:.5 F5:2 E5:1.5 G5:.5 C5:2 D5:1.5 F5:.5 A4:2 Bb4:1.5 D5:.5 F5:2"},{"i":"piano","v":0.45,"n":"F3:0.5 A3:0.5 C4:0.5 A3:0.5 F3:0.5 A3:0.5 C4:0.5 A3:0.5 C3:0.5 E3:0.5 G3:0.5 E3:0.5 C3:0.5 E3:0.5 G3:0.5 E3:0.5 D3:0.5 F3:0.5 A3:0.5 F3:0.5 D3:0.5 F3:0.5 A3:0.5 F3:0.5 Bb2:0.5 D3:0.5 F3:0.5 D3:0.5 Bb2:0.5 D3:0.5 F3:0.5 D3:0.5"},{"i":"pad","v":0.4,"n":"F2+C3+A3:4 C3+G3+E4:4 D3+A3+F4:4 Bb2+F3+D4:4"}]},"baby-giggles":{"b":112,"l":[{"i":"marimba","v":0.9,"n":"C5:.5 E5:.5 G5:.5 E5:.5 C5:1 r:1 D5:.5 G5:.5 A5:.5 G5:.5 D5:1 r:1 E5:.5 G5:.5 A5:.5 G5:.5 E5:1 G5:1 A5:1 G5:1 E5:1 C5:1"},{"i":"bass","v":0.45,"n":"C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 F3:2 G3:2"},{"i":"bell","v":0.35,"n":"C6:2 r:2 C6:2 r:2 C6:2 r:2 C6:2 r:2"}]},"garden-breeze":{"b":96,"l":[{"i":"flute","v":0.7,"n":"B4:2 G4:1 E4:1 G4:2 E4:2 D5:2 B4:1 G4:1 A4:2 F#4:2"},{"i":"pluck","v":0.6,"n":"E3:0.5 B3:0.5 G3:0.5 B3:0.5 E3:0.5 B3:0.5 G3:0.5 B3:0.5 C3:0.5 G3:0.5 E3:0.5 G3:0.5 C3:0.5 G3:0.5 E3:0.5 G3:0.5 G2:0.5 D3:0.5 B2:0.5 D3:0.5 G2:0.5 D3:0.5 B2:0.5 D3:0.5 D3:0.5 A3:0.5 F#3:0.5 A3:0.5 D3:0.5 A3:0.5 F#3:0.5 A3:0.5"},{"i":"bass","v":0.5,"n":"E2:4 C3:4 G2:4 D3:4"}]},"royal-fanfare":{"b":100,"l":[{"i":"brass","v":0.75,"n":"D4:1 D4:.5 D4:.5 F#4:1 A4:1 D5:2 A4:1 F#4:1 G4:1 G4:.5 G4:.5 B4:1 D5:1 A4:2 r:2 F#5:1 E5:.5 D5:.5 E5:1 F#5:1 G5:2 F#5:1 D5:1 E5:1 E5:.5 E5:.5 D5:1 B4:1 D5:4"},{"i":"bass","v":0.65,"n":"D3:2 D3:2 D3:2 D3:2 G2:2 G2:2 A2:2 A2:2 D3:2 D3:2 G2:2 G2:2 A2:2 A2:2 D3:2 D3:2"},{"i":"perc","v":0.7,"n":"k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1 k:1 s:1"}]},"dhol-dhamaka":{"b":126,"l":[{"i":"reed","v":0.7,"n":"D5:1 D5:.5 E5:.5 F#5:1 E5:1 D5:1 C5:1 A4:2 B4:1 B4:.5 C5:.5 D5:1 C5:1 A4:2 r:2 D5:1 D5:.5 E5:.5 F#5:1 A5:1 G5:1 F#5:1 E5:2 D5:1 C5:.5 B4:.5 A4:1 B4:1 D5:4"},{"i":"pad","v":0.35,"n":"D3+A3:32"},{"i":"perc","v":0.85,"n":"d:1 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:1 t:.5 d:.5 d:1 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:1 t:.5 d:.5 d:1 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:1 t:.5 d:.5 d:1 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:.5 d:.5 t:.5 t:.5 d:1 t:.5 d:.5"},{"i":"perc","v":0.4,"n":"h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5 h:.5"}]},"shehnai-shubh":{"b":72,"l":[{"i":"reed","v":0.75,"n":"E5:2 F#5:1 G5:1 A5:2 G5:1 F#5:1 E5:2 D5:1 C5:1 D5:2 r:2 G5:2 A5:1 B5:1 C6:2 B5:1 A5:1 G5:2 F#5:1 E5:1 D5:2 C5:2"},{"i":"pad","v":0.45,"n":"C3+G3:16 C3+G3:16"},{"i":"perc","v":0.4,"n":"t:2 r:1 t:1 t:2 r:1 t:1 t:2 r:1 t:1 t:2 r:1 t:1 t:2 r:1 t:1 t:2 r:1 t:1 t:2 r:1 t:1 t:2 r:1 t:1"}]},"bhoopali-morning":{"b":68,"l":[{"i":"flute","v":0.8,"n":"C5:2 D5:1 E5:1 G5:2 E5:2 D5:1 E5:1 G5:1 A5:1 G5:2 E5:2 A5:2 G5:1 E5:1 D5:2 C5:2 E5:1 D5:1 C5:1 A4:1 C5:4"},{"i":"pad","v":0.5,"n":"C3+G3+C4:32"},{"i":"bell","v":0.3,"n":"C6:8 C6:8 C6:8 C6:8"}]},"nostalgia":{"b":66,"l":[{"i":"piano","v":0.8,"n":"E5:2 C5:1 A4:1 A4:2 C5:1 F5:1 E5:2 G5:1 E5:1 D5:2 B4:2"},{"i":"piano","v":0.45,"n":"A2:0.5 C3:0.5 E3:0.5 C3:0.5 A2:0.5 C3:0.5 E3:0.5 C3:0.5 F2:0.5 A2:0.5 C3:0.5 A2:0.5 F2:0.5 A2:0.5 C3:0.5 A2:0.5 C3:0.5 E3:0.5 G3:0.5 E3:0.5 C3:0.5 E3:0.5 G3:0.5 E3:0.5 G2:0.5 B2:0.5 D3:0.5 B2:0.5 G2:0.5 B2:0.5 D3:0.5 B2:0.5"},{"i":"pad","v":0.4,"n":"A2+E3+A3+C4:4 F2+C3+F3+A3:4 C3+G3+C4+E4:4 G2+D3+G3+B3:4"}]},"confetti-pop":{"b":140,"l":[{"i":"pluck","v":0.7,"n":"C5:.5 E5:.5 G5:.5 E5:.5 C5:.5 E5:.5 G5:1 B4:.5 D5:.5 G5:.5 D5:.5 B4:.5 D5:.5 G5:1 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 C5:.5 E5:1 F5:.5 A5:.5 C6:.5 A5:.5 F5:.5 A5:.5 C6:1 C5:.5 E5:.5 G5:.5 E5:.5 C5:.5 E5:.5 G5:1 B4:.5 D5:.5 G5:.5 D5:.5 B4:.5 D5:.5 G5:1 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 C5:.5 E5:1 F5:.5 A5:.5 C6:.5 A5:.5 F5:.5 A5:.5 C6:1"},{"i":"bass","v":0.65,"n":"C3:0.5 C4:0.5 C3:0.5 C4:0.5 C3:0.5 C4:0.5 C3:0.5 C4:0.5 G2:0.5 G3:0.5 G2:0.5 G3:0.5 G2:0.5 G3:0.5 G2:0.5 G3:0.5 A2:0.5 A3:0.5 A2:0.5 A3:0.5 A2:0.5 A3:0.5 A2:0.5 A3:0.5 F2:0.5 F3:0.5 F2:0.5 F3:0.5 F2:0.5 F3:0.5 F2:0.5 F3:0.5 C3:0.5 C4:0.5 C3:0.5 C4:0.5 C3:0.5 C4:0.5 C3:0.5 C4:0.5 G2:0.5 G3:0.5 G2:0.5 G3:0.5 G2:0.5 G3:0.5 G2:0.5 G3:0.5 A2:0.5 A3:0.5 A2:0.5 A3:0.5 A2:0.5 A3:0.5 A2:0.5 A3:0.5 F2:0.5 F3:0.5 F2:0.5 F3:0.5 F2:0.5 F3:0.5 F2:0.5 F3:0.5"},{"i":"perc","v":0.7,"n":"k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5 k:1 h:.5 h:.5 s:1 h:.5 h:.5"}]},"serenade":{"b":84,"l":[{"i":"flute","v":0.8,"n":"B4:2 G4:1 B4:1 E5:2 D5:1 C5:1 A4:2 C5:1 E5:1 D#5:2 F#5:1 B4:1"},{"i":"pad","v":0.5,"n":"E3+G3+B3:4 C3+G3+E4:4 A2+E3+C4:4 B2+D#3+F#3+A3:4"},{"i":"bass","v":0.5,"n":"E2:4 C3:4 A2:4 B2:4"}]}};

  var ctx = null;
  var master = null;
  var noise = null;
  var sess = null; // chalta hua gaana
  var suspendTimer = 0;
  var fileAudio = null;
  var parsed = {};

  // File ka raasta: ye script assets/ mein hai, mp3 assets/music/ mein honge.
  var base = "";
  try {
    var cs = document.currentScript;
    if (cs && cs.src) base = cs.src.replace(/[^\/]*$/, "");
  } catch (e) {
    base = "";
  }

  // ---------- notes padhna ----------
  var IDX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function freqOf(name) {
    var m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
    if (!m) return 0;
    var midi = 12 * (parseInt(m[3], 10) + 1) + IDX[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // "C3+E3+G3:4 r:.5 k:1" -> [ { f:[freqs], p:"k", d:beats } ]
  function parseLayer(text) {
    var out = [];
    var toks = text.split(/\s+/);
    for (var i = 0; i < toks.length; i++) {
      if (!toks[i]) continue;
      var parts = toks[i].split(":");
      var d = parts.length > 1 ? parseFloat(parts[1]) : 1;
      var head = parts[0];
      var ev = { d: d };
      if (head === "r") {
        // chuppi
      } else if (/^[a-z]$/.test(head)) {
        ev.p = head;
      } else {
        var fs = [];
        var names = head.split("+");
        for (var j = 0; j < names.length; j++) {
          var f = freqOf(names[j]);
          if (f) fs.push(f);
        }
        ev.f = fs;
      }
      out.push(ev);
    }
    return out;
  }

  function getTrack(id) {
    if (parsed[id]) return parsed[id];
    var t = TRACKS[id];
    if (!t) return null;
    var layers = [];
    var beats = 0;
    for (var i = 0; i < t.l.length; i++) {
      var evs = parseLayer(t.l[i].n);
      var sum = 0;
      for (var k = 0; k < evs.length; k++) sum += evs[k].d;
      if (sum > beats) beats = sum;
      layers.push({ i: t.l[i].i, v: t.l[i].v, e: evs });
    }
    parsed[id] = { spb: 60 / t.b, beats: beats, layers: layers };
    return parsed[id];
  }

  // ---------- awaaz ka saaman ----------
  function audioContext() {
    if (ctx) return ctx;
    var AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      var comp = ctx.createDynamicsCompressor();
      master = ctx.createGain();
      master.gain.value = 0.3;
      master.connect(comp);
      comp.connect(ctx.destination);
      var len = ctx.sampleRate;
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = noise.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  // gain ka lifafa: tez shuru, dheere khatam
  function env(g, t, attack, peak, hold, release) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.setValueAtTime(Math.max(peak, 0.0002), t + Math.max(attack, hold));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack, hold) + release);
  }

  function osc(type, f, t, end, dest, detune) {
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    if (detune) o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(end);
    return o;
  }

  function filter(type, f, q, dest) {
    var fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    fl.connect(dest);
    return fl;
  }

  // ---------- saaz (instruments): har ek ek note bajata hai ----------
  var VOICES = {
    box: function (f, t, d, v, out) {
      var g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.012, 0.9 * v, 0, Math.max(d, 0.5) + 0.5);
      var end = t + d + 1.1;
      osc("sine", f, t, end, g);
      var h = ctx.createGain();
      h.gain.value = 0.5;
      h.connect(g);
      osc("triangle", f * 2, t, end, h);
    },
    piano: function (f, t, d, v, out) {
      var g = ctx.createGain();
      var lp = filter("lowpass", Math.min(f * 7, 5000), 0.7, out);
      g.connect(lp);
      env(g, t, 0.008, 0.8 * v, 0.02, Math.max(d, 0.4) + 0.9);
      var end = t + d + 1.6;
      osc("triangle", f, t, end, g);
      var h2 = ctx.createGain();
      h2.gain.value = 0.35;
      h2.connect(g);
      osc("sine", f * 2, t, end, h2);
      var h3 = ctx.createGain();
      h3.gain.value = 0.12;
      h3.connect(g);
      osc("sine", f * 3, t, end, h3);
    },
    bell: function (f, t, d, v, out) {
      var parts = [1, 2.76, 5.4];
      var amps = [1, 0.45, 0.2];
      for (var i = 0; i < parts.length; i++) {
        var g = ctx.createGain();
        g.connect(out);
        env(g, t, 0.003, 0.7 * v * amps[i], 0, 1.6 - i * 0.4);
        osc("sine", f * parts[i], t, t + 2.2, g);
      }
    },
    pluck: function (f, t, d, v, out) {
      var g = ctx.createGain();
      var lp = filter("lowpass", 3200, 0.8, out);
      lp.frequency.setValueAtTime(3200, t);
      lp.frequency.exponentialRampToValueAtTime(600, t + 0.35);
      g.connect(lp);
      env(g, t, 0.004, 0.55 * v, 0, Math.max(d, 0.3) + 0.35);
      osc("sawtooth", f, t, t + d + 0.9, g);
    },
    pad: function (f, t, d, v, out) {
      var g = ctx.createGain();
      var lp = filter("lowpass", 900, 0.5, out);
      g.connect(lp);
      var a = Math.min(Math.max(d * 0.3, 0.05), 0.7);
      env(g, t, a, 0.35 * v, d, 0.8);
      osc("sawtooth", f, t, t + d + 1, g, -6);
      osc("sawtooth", f, t, t + d + 1, g, 6);
    },
    flute: function (f, t, d, v, out) {
      var g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.07, 0.6 * v, d * 0.85, 0.14);
      var o = osc("sine", f, t, t + d + 0.3, g);
      osc("sine", f * 2, t, t + d + 0.3, (function () {
        var h = ctx.createGain();
        h.gain.value = 0.08;
        h.connect(g);
        return h;
      })());
      var lfo = ctx.createOscillator();
      var lg = ctx.createGain();
      lfo.frequency.value = 5;
      lg.gain.value = f * 0.007;
      lfo.connect(lg);
      lg.connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + d + 0.3);
    },
    marimba: function (f, t, d, v, out) {
      var g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.004, 0.85 * v, 0, 0.35 + Math.min(d, 1) * 0.3);
      osc("sine", f, t, t + 1.2, g);
      var h = ctx.createGain();
      h.gain.value = 0.25;
      h.connect(g);
      osc("sine", f * 4, t, t + 0.4, h);
    },
    reed: function (f, t, d, v, out) {
      var g = ctx.createGain();
      var bp = filter("bandpass", 1400, 1.1, out);
      g.connect(bp);
      env(g, t, 0.05, 1.3 * v, d * 0.9, 0.16);
      var o1 = osc("sawtooth", f, t, t + d + 0.4, g, -4);
      osc("sawtooth", f, t, t + d + 0.4, g, 5);
      var lfo = ctx.createOscillator();
      var lg = ctx.createGain();
      lfo.frequency.value = 5.5;
      lg.gain.value = f * 0.009;
      lfo.connect(lg);
      lg.connect(o1.frequency);
      lfo.start(t);
      lfo.stop(t + d + 0.4);
    },
    brass: function (f, t, d, v, out) {
      var g = ctx.createGain();
      var lp = filter("lowpass", 700, 0.9, out);
      lp.frequency.setValueAtTime(600, t);
      lp.frequency.exponentialRampToValueAtTime(2600, t + 0.09);
      g.connect(lp);
      env(g, t, 0.03, 0.55 * v, d * 0.85, 0.12);
      osc("sawtooth", f, t, t + d + 0.3, g);
    },
    bass: function (f, t, d, v, out) {
      var g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.01, 0.9 * v, 0, Math.max(d, 0.3) + 0.25);
      osc("sine", f, t, t + d + 0.8, g);
      var h = ctx.createGain();
      h.gain.value = 0.4;
      h.connect(g);
      osc("triangle", f, t, t + d + 0.8, h);
    }
  };

  function noiseHit(t, dur, type, f, q, peak, out) {
    var s = ctx.createBufferSource();
    s.buffer = noise;
    var fl = filter(type, f, q, out);
    var g = ctx.createGain();
    g.connect(fl);
    env(g, t, 0.002, peak, 0, dur);
    s.connect(g);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  function drum(code, t, v, out) {
    var g;
    var o;
    if (code === "k") {
      g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.003, 0.95 * v, 0, 0.26);
      o = osc("sine", 140, t, t + 0.35, g);
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    } else if (code === "s") {
      noiseHit(t, 0.16, "bandpass", 1800, 0.7, 0.7 * v, out);
      g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.002, 0.35 * v, 0, 0.1);
      osc("sine", 190, t, t + 0.2, g);
    } else if (code === "h") {
      noiseHit(t, 0.05, "highpass", 7000, 0.7, 0.35 * v, out);
    } else if (code === "c") {
      noiseHit(t, 0.12, "bandpass", 1200, 0.8, 0.6 * v, out);
      noiseHit(t + 0.012, 0.1, "bandpass", 1500, 0.8, 0.4 * v, out);
    } else if (code === "d") {
      g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.004, 1 * v, 0, 0.42);
      o = osc("sine", 120, t, t + 0.6, g);
      o.frequency.setValueAtTime(120, t);
      o.frequency.exponentialRampToValueAtTime(62, t + 0.18);
      noiseHit(t, 0.03, "highpass", 3000, 0.7, 0.25 * v, out);
    } else if (code === "t") {
      g = ctx.createGain();
      g.connect(out);
      env(g, t, 0.003, 0.6 * v, 0, 0.22);
      o = osc("sine", 330, t, t + 0.4, g);
      o.frequency.setValueAtTime(330, t);
      o.frequency.exponentialRampToValueAtTime(220, t + 0.09);
    }
  }

  // ek poora loop schedule karo (audio ki apni ghadi par, isliye gap nahi aata)
  function scheduleLoop(trk, t0, out) {
    for (var li = 0; li < trk.layers.length; li++) {
      var L = trk.layers[li];
      var voice = VOICES[L.i];
      var t = t0;
      for (var k = 0; k < L.e.length; k++) {
        var ev = L.e[k];
        var dur = ev.d * trk.spb;
        if (ev.p) drum(ev.p, t, L.v, out);
        else if (ev.f && voice) for (var n = 0; n < ev.f.length; n++) voice(ev.f[n], t, dur, L.v, out);
        t += dur;
      }
    }
    return trk.beats * trk.spb;
  }

  // ---------- bahar ka API ----------
  function stopSynth() {
    if (!sess) return;
    sess.alive = false;
    w.clearTimeout(sess.timer);
    var s = sess;
    sess = null;
    try {
      s.gain.gain.cancelScheduledValues(ctx.currentTime);
      s.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    } catch (e) {
      /* ignore */
    }
    w.setTimeout(function () {
      try {
        s.gain.disconnect();
      } catch (e) {
        /* ignore */
      }
    }, 600);
    suspendTimer = w.setTimeout(function () {
      if (ctx && !sess && ctx.state === "running") ctx.suspend();
    }, 700);
  }

  function stopFile() {
    if (fileAudio) {
      try {
        fileAudio.pause();
      } catch (e) {
        /* ignore */
      }
      fileAudio = null;
    }
  }

  function stop() {
    stopSynth();
    stopFile();
  }

  function playSynth(id) {
    var trk = getTrack(id);
    var c = audioContext();
    if (!trk || !c) return false;
    w.clearTimeout(suspendTimer);
    if (c.state === "suspended") c.resume();
    stopSynth();
    var s = { alive: true, timer: 0, gain: c.createGain() };
    s.gain.connect(master);
    sess = s;
    var t = c.currentTime + 0.1;
    function next() {
      if (!s.alive) return;
      var len = scheduleLoop(trk, t, s.gain);
      t += len;
      var wait = (t - c.currentTime - 1) * 1000;
      s.timer = w.setTimeout(next, Math.max(250, wait));
    }
    next();
    return true;
  }

  function playFile(id) {
    if (!/^[a-z0-9-]+$/.test(id) || !base) return false;
    try {
      stopFile();
      fileAudio = new Audio(base + "music/" + id + ".mp3");
      fileAudio.loop = true;
      fileAudio.volume = 0.7;
      var p = fileAudio.play();
      if (p && p.catch) p.catch(function () {});
      return true;
    } catch (e) {
      return false;
    }
  }

  w.UtsavMusic = {
    has: function (id) {
      return !!TRACKS[id];
    },
    ids: function () {
      return Object.keys(TRACKS);
    },
    play: function (id) {
      stop();
      return TRACKS[id] ? playSynth(id) : playFile(id);
    },
    stop: stop,
    playing: function () {
      return !!sess || !!fileAudio;
    }
  };
})(window);
