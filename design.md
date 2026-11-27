# DESIGN.md
# Bharat Digital Inspired Website — Design System

## 1. Design Philosophy

Build a modern, premium, India-inspired website based on the visual direction of the "Bharat Digital — Build for Bharat Fellowship" website.

The website should feel:
- Modern yet rooted in Indian identity
- Minimalistic but visually impactful
- Editorial, sophisticated, and professional
- Institutional yet approachable
- Clean, spacious, and highly structured
- Premium, with smooth and subtle animations

Avoid generic SaaS templates, excessive gradients, glassmorphism, and overly rounded components.

The website should resemble a contemporary Indian design institution, cultural initiative, or national digital platform.

---

## 2. Color Palette

### Primary Colors

- Background Cream: `#F5F2E9`
- Off White: `#FAF8F3`
- Deep Charcoal: `#20211F`
- Muted Black: `#171816`
- Warm Grey: `#77766F`

### Accent Colors

- Indian Saffron: `#D96B35`
- Terracotta: `#B95736`
- Muted Olive: `#777B55`
- Deep Forest Green: `#344B3D`

### Usage

- Use cream/off-white for primary backgrounds.
- Use charcoal for headings and body text.
- Use saffron and terracotta sparingly for emphasis.
- Use olive and forest green for occasional visual contrast.
- Avoid bright neon colors and excessive saturation.

The overall website should have a warm, earthy, editorial appearance.

---

## 3. Typography

Typography is one of the most important elements of this design.

### Primary Heading Font

Use a bold, expressive editorial serif.

Recommended:
- Instrument Serif
- Cormorant Garamond
- Playfair Display

### Secondary Font

Use a clean, modern sans-serif.

Recommended:
- Inter
- DM Sans
- Manrope

### Typography Hierarchy

Hero Heading:
- Desktop: 96–140px
- Tablet: 64–90px
- Mobile: 48–64px
- Font weight: 400–500
- Line height: 0.95–1.05
- Letter spacing: -0.04em

Section Headings:
- Desktop: 56–80px
- Mobile: 36–48px
- Line height: 1.05

Card Headings:
- 24–36px

Body Text:
- 16–18px
- Line height: 1.6–1.8

Labels:
- 11–13px
- Uppercase
- Letter spacing: 0.12em

### Typography Rules

- Use oversized typography to create visual impact.
- Combine editorial serif headings with modern sans-serif body text.
- Use intentional line breaks.
- Keep paragraphs narrow for readability.
- Avoid excessive bold text.
- Maintain a clear hierarchy between headings, descriptions, and labels.

---

## 4. Layout System

### Container

Maximum content width: 1440px

Desktop horizontal padding: 64–80px
Tablet horizontal padding: 32–48px
Mobile horizontal padding: 20–24px

### Grid

Use a 12-column grid for desktop layouts.

- Large editorial sections: 7/5 or 8/4 split
- Content sections: 6/6 split
- Cards: 3-column or 2-column layout
- Mobile: single-column layout

### Spacing

Use generous whitespace.

Section spacing:
- Desktop: 120–180px
- Tablet: 80–120px
- Mobile: 64–96px

Component spacing:
- Small: 8px
- Medium: 16px
- Large: 32px
- Extra Large: 64px

Avoid cluttered layouts.

---

## 5. Navigation

Create a minimal, sophisticated navigation bar.

### Structure

Left:
- Brand logo or wordmark

Center or Right:
- About
- Initiatives
- Projects
- Fellowship
- Contact

Far Right:
- Primary CTA button

### Styling

- Background: warm cream
- Height: 80–96px
- Thin bottom border
- Dark text
- Minimal icons
- No heavy shadows

### Behavior

- Sticky navigation
- Smooth hover transitions
- Underline animation on links
- Mobile hamburger menu
- Smooth mobile menu reveal

---

## 6. Hero Section

The hero must be the strongest visual element.

### Layout

- Full viewport or near-full viewport height
- Oversized editorial heading
- Minimal supporting paragraph
- Small uppercase section label
- Strong photographic or graphic element
- One clear primary CTA

### Example Structure

[01 / INTRODUCTION]

BUILDING
FOR A
BETTER BHARAT.

A new generation of ideas, people, and technology
shaping India's digital future.

[EXPLORE OUR WORK →]

### Design Guidelines

- Use asymmetrical composition.
- Allow headings to occupy substantial visual space.
- Maintain strong contrast between typography and imagery.
- Use authentic Indian documentary photography.
- Avoid generic corporate stock images.
- Add subtle geometric or archival-inspired elements.

### Hero Animation

- Heading reveals line by line.
- Description fades upward.
- Image reveals with a subtle mask animation.
- CTA appears last.
- Avoid exaggerated movement.

---

## 7. Section Design

Use an editorial storytelling structure.

Each major section should include:

1. Small section number
2. Uppercase category label
3. Large expressive heading
4. Supporting description
5. Visual content
6. Optional CTA

### Example

[02 / OUR MISSION]

TECHNOLOGY
WITH PURPOSE.

We believe meaningful innovation begins with
understanding the people it serves.

### Section Styling

- Large vertical spacing
- Thin horizontal divider lines
- Clear content hierarchy
- Asymmetrical text/image positioning
- Alternating section compositions
- Minimal decorative elements

---

## 8. Photography and Imagery

Imagery should communicate authenticity.

### Photography Direction

- Documentary-style photographs
- Indian communities and everyday life
- Architecture and public spaces
- People interacting with technology
- Natural lighting
- Warm, slightly muted tones
- Strong compositions
- Real environments

### Image Treatment

- Large image containers
- Minimal rounded corners
- Occasional full-bleed images
- Subtle grain when appropriate
- Slightly desaturated color grading
- Natural shadows and contrast

Avoid:
- Generic AI-looking portraits
- Corporate handshake imagery
- Overly polished stock photography
- Excessive filters

---

## 9. Cards and Project Showcase

Project cards should feel editorial rather than like traditional SaaS cards.

### Card Structure

- Large image
- Small category label
- Project title
- Short description
- Minimal arrow icon

### Styling

- Border radius: 0–8px
- No heavy box shadows
- Thin dividers
- Large image areas
- Generous spacing

### Hover Behavior

- Image scales to 1.03
- Arrow shifts slightly
- Title or underline subtly changes
- Transition duration: 300–500ms

### Grid

Desktop: 2–3 columns
Tablet: 2 columns
Mobile: 1 column

---

## 10. Buttons

Buttons should feel clean, functional, and intentional.

### Primary Button

- Background: charcoal
- Text: cream
- Padding: 16px 28px
- Border radius: 2–4px
- Uppercase or medium-weight label
- Small arrow icon

### Secondary Button

- Transparent background
- Thin dark border
- Dark text
- Minimal arrow icon

### Text Link

- No background
- Underline or bottom border
- Animated arrow

### Hover Effects

- Subtle background transition
- Arrow movement
- Smooth easing
- No unnecessary bounce effects

---

## 11. Decorative Elements

Use subtle details inspired by editorial publications and institutional design.

Possible elements:
- Section numbering: 01, 02, 03
- Thin horizontal rules
- Small uppercase labels
- Coordinate-style metadata
- Minimal grid lines
- Archival-style captions
- Simple geometric forms
- Small Indian-language typography accents

Do not use decorative elements excessively.

---

## 12. Animation System

Animations should feel premium and restrained.

Recommended libraries:
- Framer Motion / Motion
- GSAP
- Lenis for smooth scrolling

### Page Load

1. Navigation fades in.
2. Hero heading reveals.
3. Supporting text appears.
4. Hero imagery reveals.
5. CTA enters.

### Scroll Animations

- Fade upward: 20–40px
- Opacity: 0 to 1
- Duration: 0.6–1.0 seconds
- Stagger: 0.08–0.15 seconds

### Image Animations

- Subtle parallax
- Mask reveals
- Gentle scaling
- Scroll-triggered transitions

### Hover Animations

- Underline expansion
- Arrow translation
- Image zoom
- Color transitions

### Important Rules

- Animations must not interrupt reading.
- Avoid excessive parallax.
- Avoid unnecessary 3D effects.
- Respect prefers-reduced-motion.
- Prioritize performance.

---

## 13. Footer

Create a large editorial footer.

### Structure

Top:
- Large closing statement
- Contact or collaboration CTA

Middle:
- Brand identity
- Navigation links
- Social links

Bottom:
- Copyright
- Privacy policy
- Terms
- Location or institutional information

### Styling

- Dark charcoal background
- Cream typography
- Large serif heading
- Thin separators
- Spacious layout

Example:

LET'S BUILD
WHAT'S NEXT.

[GET IN TOUCH →]

---

## 14. Responsive Design

### Desktop

- Full editorial layouts
- Oversized typography
- Multi-column grids
- Large photography
- Asymmetrical compositions

### Tablet

- Reduced heading sizes
- Simplified grid structure
- Balanced spacing
- Smaller imagery

### Mobile

- Single-column layouts
- Readable heading sizes
- Collapsible navigation
- Full-width images
- Touch-friendly buttons
- Reduced animation complexity

Do not simply scale down the desktop layout.
Recompose the layout for smaller screens.

---

## 15. Technical Recommendations

Recommended stack:

- Next.js
- React
- TypeScript
- Tailwind CSS
- Motion / Framer Motion
- GSAP where needed
- Lucide Icons

### Performance

- Use optimized images.
- Use modern image formats.
- Lazy-load below-the-fold media.
- Minimize animation-related layout shifts.
- Use semantic HTML.
- Maintain accessibility standards.
- Ensure responsive behavior.

---

## 16. CSS Design Tokens

:root {
  --background: #F5F2E9;
  --background-secondary: #FAF8F3;
  --foreground: #20211F;
  --foreground-muted: #77766F;

  --accent-primary: #D96B35;
  --accent-secondary: #B95736;
  --accent-olive: #777B55;
  --accent-green: #344B3D;

  --font-heading: "Instrument Serif", serif;
  --font-body: "DM Sans", sans-serif;

  --container-width: 1440px;

  --spacing-section: 144px;
  --spacing-container: 72px;

  --radius-small: 4px;
  --radius-medium: 8px;

  --transition-fast: 200ms ease;
  --transition-medium: 400ms ease;
  --transition-slow: 800ms ease;
}

---

## 17. Things to Avoid

Do not use:
- Generic SaaS landing-page styling
- Excessive gradient backgrounds
- Glassmorphism everywhere
- Neon accent colors
- Large rounded pill cards
- Heavy shadows
- Excessive iconography
- Cluttered layouts
- Overly complicated animations
- Generic stock imagery
- Unnecessary visual noise

---

## 18. Final Design Direction

The final website should feel like a modern Indian editorial experience.

It should combine:

- The sophistication of a premium design studio
- The credibility of a national institution
- The storytelling of an editorial publication
- The warmth of Indian cultural identity
- The usability of a modern digital product

Every section should feel intentionally composed.

Typography, whitespace, imagery, and subtle interactions
should create the visual experience.

The design must feel original, polished, and production-ready.

---

## 19. Instructions for AI Coding Agents

Read this DESIGN.md before implementing the website.

Follow the design system consistently.

Implementation priorities:

1. Establish global typography and colors.
2. Build the responsive layout system.
3. Create reusable navigation and footer components.
4. Implement the editorial hero section.
5. Build numbered storytelling sections.
6. Implement image-based project showcases.
7. Add subtle animations.
8. Optimize for mobile devices.
9. Ensure accessibility and performance.
10. Refine spacing, typography, and visual consistency.

Do not default to generic component-library styling.

Use custom layouts that preserve the editorial identity.

The final result should feel like a carefully art-directed,
premium Indian digital experience.