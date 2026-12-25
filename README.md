# Zeke Gamby — visual research portfolio

Static website at https://zekegamby.com/, published through GitHub Pages.

## Experience

The homepage features a 17-second silent Again Robotics hand film (“From simulation to print to moving in 11 hours”) cut from Zeke’s December 2026 studio footage of the current hand, followed by ten selected physical experiments and CAD studies; the first four are photographs of the current hand. The film opens as a full-width, muted autoplay loop with subtle sticky parallax, followed by the introduction. Minimal pause and sound controls remain available; reduced-motion preferences disable autoplay and parallax. Visitors can filter the gallery, enlarge images and browse with arrow keys. The research explanation sits beneath the work with expandable technical context. The box-tracking Motion Studio is accessible from navigation and a prominent homepage link. The camera-based motion-capture route remains redirected.

- `index.html`, `assets/research.css`, `assets/research.js`: responsive portfolio and accessible native-dialog image viewer.
- `motion-lab.html`: restored V14R3 wrist-assisted box-tracking study; no camera access or camera experiment links.
- `portfolio.html`: secondary past-work index, linked from the homepage navigation and footer.
- `project1.html`, `idle-motion.html`, `ball-grabber.html`, `wearable-products.html`, `order-in-chaos.html`: restored earlier case studies, with navigation back to the portfolio and current research.
- `whenabouts/`: Whenabouts, a multiplayer photo guessing game (place and year). Not linked from the portfolio. Photos come from Wikimedia Commons at play time; rooms use public MQTT relays.
- `camera-motion-lab.html`: redirect to the research homepage.
- LinkedIn: https://www.linkedin.com/in/zeke-gamby-300028306/

## Media provenance

All gallery files are web-optimised derivatives; source geometry and photos are unchanged except for the explicitly labelled studio visualisation.

| Public asset | Source | Description |
| --- | --- | --- |
| `assets/gallery/v14-studio.webp` | Image generation based on `V14_Skin_Actual_CAD_Preview.png` | Studio visualisation, visibly labelled; not a photograph or simulation result. |
| `assets/gallery/v14-cad-study.webp` | `V14_Skin_Actual_CAD_Preview.png`, Library `libfile_c170b63b5cd48191a5b0dc7978ffe5a4` | Original V14 CAD study. |
| `assets/gallery/opposed-digits-cad.webp` | `OP02_Hero.png`, Library `libfile_ec93c2ac7b3c819185cfd891bdfdd926` | Earlier OP02 CAD study; untested physical performance. |
| `assets/gallery/finger-mechanism-cad.webp` | `V20_Hero.png`, Library `libfile_14670a20ec4c8191b200d591e37a877b` | Earlier V20 mechanism CAD study. |
| `assets/gallery/early-test-series.webp` | `IMG_0972.JPG`, Library `libfile_1d3f1e1131108191b0725cc1c56a0190` | Physical material samples, joints and actuated finger. |
| `assets/gallery/printed-joint.webp` | `IMG_0987.JPG`, Library `libfile_f27efc6d2a608191a03719de7db19d27` | Close-up photograph of an earlier physical joint. |
| `assets/gallery/skin-test.webp` | `IMG_0980.JPG`, Library `libfile_333a42cf8cc08191ad8124e640971f32` | Photograph of an earlier skin experiment. |
| `assets/again-robotics-hand-film.mp4` | Studio clips `C0010.MP4`, `C0013.MP4` and photo `DSC08937.JPG` (December 2026) | 17-second silent hero film of the current hand; actual footage, white-balanced and exposure-corrected, no clipped highlights. The “11 hours” figure is Zeke’s. |
| `assets/again-robotics-hand-poster.jpg` | Frame from `C0013.MP4` | Hero poster and social image. |
| `assets/gallery/current-hand-*.webp` | `DSC08937.JPG`, `DSC08943.JPG`, `DSC08939.JPG`, `DSC08926.JPG` | Photographs of the current hand; white balance and exposure corrected. |
| `assets/again-robotics-product-film.mp4` | Photo-booth clips `MVI_4323.MP4`, `MVI_4317.MP4`, `MVI_4316.MP4`, `MVI_4319.MP4`, plus printing clip `IMG_0187.MOV`; edited master Library `libfile_96c647ad875481918b6898e3a026dc47` | Previous 43-second product film, no longer on the homepage; actual footage, real-time movement cuts, original electronic score. No desk footage, simulations, generated imagery or fabricated interface. Closed-loop automation is labelled as a goal. |
| `assets/again-robotics-product-poster.jpg` | Frame from `MVI_4323.MP4` with the film title overlaid | Actual studio footage. |
| `assets/current-hand-demo.mp4` | `IMG_0377.MOV`, Library `libfile_8737d17363e88191aef642a397bc91f8` | Full 23.71-second physical thumb-and-index test; H.264/AAC, 480 × 854, approximately 705 KB. |
| `assets/current-hand-poster.jpg` | Frame at 10.5 seconds from the same uploaded video | Actual prototype. |

The generated source PNG is kept in the workspace `generated_images` directory. Gallery captions distinguish historical prints, CAD studies and visualisation from the current prototype.

## Research framing

“Modified PolyJet” refers to the design-to-print workflow, as confirmed by Zeke: connecting AI-assisted geometry and material instructions to fabrication and designer-led physical testing. Public copy does not claim new printer hardware, autonomous optimisation, assembly-free robotics or proven superiority over conventional PolyJet. Implementation details are omitted.

## Validation and editing

No build or external dependencies for the homepage. Preserve `CNAME`, `.nojekyll` and the Motion Studio’s existing vendored assets. Validate local links and media, gallery filtering/dialog controls, and live deployment. The product film autoplays muted and loops; playback pauses offscreen. Minimal playback controls and the gallery filters enhance the page with JavaScript.
