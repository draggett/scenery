# The medieval figures: what was tried, and what worked

A lord and a lady, a monk and a nun, a groom, a rider, an alewife, a guard, four minstrels. How to make one is in `making-figures.md`. This is how we came to that method: read it when something looks wrong, or when you think of a better way.

## The method, and why

**Why not let an AI make the whole figure?** We tried a generator that makes a 3D shape from one picture. The shapes are good to look at, but they are one skin without layers: sleeves grown into the sides, no fingers to speak of, no way to know how it should bend. A body that walks, sits, plays chess and wears your face needs the same skeleton and the same layout as all others. So: **their body, our clothes.** Generated shapes are still useful, for things that don't bend (hats, chessmen, a horse to put a skeleton in) and to *measure* depths that a picture doesn't show.

**Why pictures over a guide?** A picture of a dressed person fits no body. Drawn over a picture of our own body, at the same size and in the same pose, it fits to a few pixels, and every pixel has its place.

**Why nearly bare bodies?** Rocketbox's sports figures wear a swimsuit. The others have collars, lapels and folds modelled in, which show through whatever is painted over them.

## The lord and the lady: first lessons

- **Loose cloth must be loose.** The lord was only painted at first, and his gown's wide sleeves came out tight. Sleeves, collar and hat became pieces.
- **Hang it by gravity.** A sleeve built evenly round the arm looks like a bell. Its top lies *on* the arm; all the fullness hangs below.
- **Follow the picture's widths by measuring**, row by row, rather than by eye. This is why the fit page exists (`avatar-fit.html`): it lays the figure over the picture and shows what differs, worst first.
- **The base body shows through in odd places**: a hair bun under a veil, a swimsuit's strings beside the neck, toes in shoes. Flatten or sink them (`bodyMove` in the garments file moves a body's own points).
- **Light.** The first skirts looked a quarter as bright as their pictures: their surfaces faced inward. If something is too dark on one side only, look there first.

## The monk and the nun: heads

- **A side picture in true profile is worth more than anything else.** Without it the sides are a guess, and it shows in a pale streak from armpit to ankle.
- **One piece rather than three.** The nun's veil was a dome and a hanging part that met at a seam, always visible. As one sheet from crown to hem it was right at once. The same holds for wimple and veil: read as one hood, with no gap.
- **Which bone a cloth follows matters more than its shape.** A hood follows the head down to the chin, then eases to the shoulders over 12 cm. Eased from the brow down, the cloth lagged behind the jaw as she turned.
- **Hair that is only painted** needs strands, light and dark, and a soft edge; one plain brown looks like a cap.

## Skirts

They took the longest. What follows is the short form; `cloth-physics-lessons.md` has the rest.

- **24 hanging strands** came first: quick, and good for a dancer's skirt. In a long gown a knee pushed single strands aside, and they stayed there.
- **A sewn sheet of 48 × 15 points** replaced them in the castle: lengths kept down, round and across, so that a knee draws cloth from all sides.
- **Real cloth is slower than you expect.** Neighbours rub, and it soaks up the leg's push. Undamped, it looked nervous, never natural.
- **The body was wrong, not the cloth.** Someone filmed for "bending down" had their knees 75 cm apart, and no gown allows that. Bringing the knees to 30 cm mended what no setting of the cloth could.
- **Hips are not a cone.** The gown follows the figure's own outline from waist to hips, then falls.
- **Under a gown the legs aren't drawn** from the hips to the ankles, only felt by the cloth. They must be drawn when it swings up in a spin.
- **One stride is worked out and played back** for people farther off: 0.04 ms where 0.5 was needed, and shoes stay inside the hem.
- **Hands** come from movements made for bare legs, and sank into the cloth. Now they are brought out of it, and swing a little wider in a wide skirt.

## The alewife: joining instead of laying over

Pieces laid over the skin had gaps when the body moved: at the neckline first, then at the wrists. The answer was to **make cloth and skin one surface**:

1. **Find the line first, without looking at the mesh**: in the pictures, where skin turns to cloth. Hue tells it better than brightness, since shaded skin is darker than lit cloth.
2. **Slide** points that lie near the line onto it, along an edge of their triangle, taking their place in the texture with them.
3. **Cut** the triangles that still cross it, with new points on the line.
4. **Join**: the cloth starts from those very points, and so can't come away.

`py/blender/mesh_cut.py` does it, for any line. The first attempts only copied the bones' weights from the skin nearby, or put a skin-coloured lining behind the gap: smaller gaps, but gaps.

Some traps in it: the head and the body are two meshes with different weights along their seam; points that are copies of one another at a seam in the texture must be given the same weights, or a slit opens as she bows; new skin belongs to the *head's* picture, or it stays pale when someone wears their own face.

## Your own face on them

- **Paint only skin**, texel by texel, not triangle by triangle: a triangle may have the wimple's edge across it.
- **A few of the head's measured points are always wrong**, one of them by 13 cm. They drew the skull along. Leave out any that ask for a move unlike that of their neighbours.
- **Hats, veils and hoods move with the skin beneath them**, as the face changes shape.
- **Matching colour by channel has limits.** Held to a fixed range, it turned dark faces purple. The range has to follow the figure's skin.

## Hair colour and skin tone

Hair is a painted volume *and* flat cards round it, and they must agree: same average, the same light. The hardest thing is to tell skin from hair about the ears and at the hairline: red tells ear from brown hair, except on fair-haired people, for whom it goes by place. After any change here, look at blond hair on dark skin and black hair on fair skin.

## The later ones

Each went faster than the one before, since neckline, cuffs, hood and boots were ready to use. What each added:

| | |
| --- | --- |
| guard | a sleeveless coat over a quilted one: nothing pale is taken where a sleeve hangs before the side |
| miniskirt | no cloth simulation: a tube that follows hips and thighs half and half |
| drummer | two colours: the pictures are turned to one colour first, all tools run as usual, then the two are put back |
| flute player and her sister | a red gown is as red as skin, so cloth is told by its own hue; the sister is the same shapes, coloured again |

## Left as they are

Beards are painted, not modelled. Faces are rather alike, being two bodies' (a captured face helps, or another head from the wardrobe). A shoe still comes through a long gown's hem now and then. Only women's and men's grown bodies exist: no children, and little difference in age or build.

That last point is the one we would most like help with.
