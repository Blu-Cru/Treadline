import React from 'react';

/**
 * BluPathingProjectCard
 *
 * A self-contained card for the Blu Cru site's outreach or projects page.
 * No dependencies beyond React, and no CSS file: the styles are inline so it can be
 * pasted into any Create React App project.
 *
 * Usage:
 *   import BluPathingProjectCard from './components/BluPathingProjectCard';
 *   <BluPathingProjectCard />
 *
 * The links are plain <a> tags on purpose. Blu Pathing is a set of static pages in
 * public/blupathing/, not a React route, so the browser has to do a normal page load.
 * Do not swap them for react-router <Link>.
 */

const NAVY = '#1e3a5f';

const styles = {
  section: {
    background: `linear-gradient(135deg, #0d1d33 0%, ${NAVY} 100%)`,
    color: '#e8eef7',
    borderRadius: 16,
    padding: 'clamp(24px, 4vw, 44px)',
    maxWidth: 1040,
    margin: '32px auto',
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    lineHeight: 1.6,
    boxShadow: '0 12px 32px rgba(10, 21, 36, 0.35)',
  },
  layout: { display: 'flex', flexWrap: 'wrap', gap: 32, alignItems: 'center' },
  text: { flex: '1 1 340px', minWidth: 0 },
  art: { flex: '1 1 260px', minWidth: 0, maxWidth: 380, margin: '0 auto' },
  eyebrow: {
    fontFamily: "'Orbitron', 'Inter', system-ui, sans-serif",
    fontSize: 12,
    letterSpacing: '0.18em',
    textTransform: 'uppercase',
    color: '#ffc857',
    margin: '0 0 10px',
  },
  title: {
    fontFamily: "'Orbitron', 'Inter', system-ui, sans-serif",
    fontSize: 'clamp(26px, 4vw, 38px)',
    lineHeight: 1.15,
    margin: '0 0 6px',
    color: '#ffffff',
  },
  tagline: { fontSize: 18, fontWeight: 600, color: '#9fd0ff', margin: '0 0 14px' },
  body: { margin: '0 0 14px', color: '#d5e0ee', fontSize: 16 },
  list: { margin: '0 0 22px', paddingLeft: 20, color: '#d5e0ee', fontSize: 15 },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: 12 },
  primary: {
    display: 'inline-block',
    background: '#74b8ff',
    color: '#06121f',
    fontWeight: 700,
    padding: '12px 20px',
    borderRadius: 10,
    textDecoration: 'none',
  },
  secondary: {
    display: 'inline-block',
    background: 'transparent',
    color: '#ffffff',
    fontWeight: 700,
    padding: '10px 18px',
    borderRadius: 10,
    border: '2px solid #7f9cc0',
    textDecoration: 'none',
  },
  textLink: { color: '#9fd0ff', fontWeight: 600, alignSelf: 'center' },
};

function Diagram() {
  return (
    <svg
      viewBox="0 0 380 260"
      role="img"
      aria-label="A tank drive robot following a path. A circle around the robot crosses the path at its goal point."
      style={{ display: 'block', width: '100%', height: 'auto', borderRadius: 12, background: '#08111e' }}
    >
      <polyline
        points="24,220 140,220 220,110 356,66"
        fill="none"
        stroke="#6f8fb8"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="356" cy="66" r="6" fill="#5ee0a0" />
      <circle cx="134" cy="200" r="68" fill="rgba(116,184,255,0.08)" stroke="#74b8ff" strokeWidth="1.5" />
      <line x1="134" y1="200" x2="183" y2="161" stroke="#ffc857" strokeWidth="2" strokeDasharray="6 5" />
      <g transform="translate(134 200) rotate(-38)">
        <rect x="-22" y="-22" width="44" height="44" fill="rgba(116,184,255,0.18)" stroke="#74b8ff" strokeWidth="2" />
        <rect x="-22" y="-25" width="44" height="5" fill="#74b8ff" />
        <rect x="-22" y="20" width="44" height="5" fill="#74b8ff" />
        <rect x="19" y="-10" width="3" height="20" fill="#ffffff" />
      </g>
      <circle cx="183" cy="161" r="7" fill="#ffc857" stroke="#08111e" strokeWidth="2" />
    </svg>
  );
}

export default function BluPathingProjectCard({
  siteHref = '/blupathing/site/index.html',
  visualizerHref = '/blupathing/visualizer/index.html',
  explainerHref = '/blupathing/site/docs/how-it-works.html',
  githubHref = 'https://github.com/Blu-Cru/BluPathing',
}) {
  return (
    <section style={styles.section} aria-labelledby="blupathing-card-title">
      <div style={styles.layout}>
        <div style={styles.text}>
          <p style={styles.eyebrow}>Open-source project</p>
          <h2 id="blupathing-card-title" style={styles.title}>Blu Pathing</h2>
          <p style={styles.tagline}>Pure pursuit for tank drives.</p>
          <p style={styles.body}>
            Blu Pathing is our open-source path follower for FTC robots that can't strafe. It ran all of the
            autonomous pathing on our 2025-26 DECODE robot, a triple-shooter tank drive that weighed over
            45 lb. We're sharing it so other tank-drive teams don't have to start from scratch.
          </p>
          <ul style={styles.list}>
            <li>Draw a path in the browser and watch a simulated tank drive it</li>
            <li>Automatic tuning, and paths you can change without redeploying code</li>
            <li>An interactive lesson on how pure pursuit works</li>
          </ul>
          <div style={styles.buttons}>
            <a style={styles.primary} href={visualizerHref}>Open the visualizer</a>
            <a style={styles.secondary} href={siteHref}>Docs and downloads</a>
            <a style={styles.textLink} href={explainerHref}>How it works</a>
            <a style={styles.textLink} href={githubHref} target="_blank" rel="noopener noreferrer">GitHub</a>
          </div>
        </div>
        <div style={styles.art}>
          <Diagram />
        </div>
      </div>
    </section>
  );
}
