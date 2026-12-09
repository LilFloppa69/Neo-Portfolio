import { Link } from 'react-router-dom';

export default function SingularityFeatured() {
  return (
    <article className="singularity-featured group mb-8 overflow-hidden border border-white/20 bg-[#0D0D10] transition-colors duration-300 hover:border-yellow-400/70">
      <div className="singularity-featured-copy">
        <div className="flex flex-wrap items-center gap-3">
          <span className="singularity-featured-index">FEATURED PROJECT / 00</span>
          <span className="singularity-featured-live"><i /> INTERACTIVE WEBGL</span>
        </div>
        <h2>Singularity<span>.</span></h2>
        <p className="singularity-featured-subtitle">Where gravity bends light.</p>
        <p className="singularity-featured-description">A browser-native black hole laboratory. Explore Kerr orbits, tidal disruption, glowing accretion plasma, and gravitational lensing in real time.</p>
        <div className="singularity-featured-stack"><span>JavaScript</span><span>WebGL 2</span><span>GLSL ES 3.00</span><span>C++ → JS port</span></div>
        <Link to="/singularity" className="singularity-featured-link">ENTER THE SIMULATION <b>↗</b></Link>
      </div>
      <Link to="/singularity" aria-label="Open the interactive Singularity simulation" className="singularity-featured-art">
        <div className="singularity-featured-stars" />
        <div className="singularity-featured-halo" />
        <div className="singularity-featured-disk" />
        <div className="singularity-featured-shadow" />
        <div className="singularity-featured-orbit singularity-featured-orbit-one" />
        <div className="singularity-featured-orbit singularity-featured-orbit-two" />
        <span className="singularity-featured-art-label">LIVE FIELD / 13.1.4</span>
        <span className="singularity-featured-art-corner">SCROLL TO EXPLORE ↓</span>
      </Link>
    </article>
  );
}
