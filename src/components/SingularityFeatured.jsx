import { Link } from "react-router-dom";

export default function SingularityFeatured() {
  return (
    <article className="singularity-featured group mb-8 overflow-hidden border border-white/20 bg-black transition-colors duration-300 hover:border-yellow-400/70">
      <div className="singularity-featured-copy">
        <div className="flex flex-wrap items-center gap-3">
          <span className="singularity-featured-index">
            FEATURED PROJECT / 00
          </span>
          <span className="singularity-featured-live">
            <i /> INTERACTIVE WEBGL
          </span>
        </div>
        <h2>
          Singularity<span>.</span>
        </h2>
        <p className="singularity-featured-subtitle">
          Where gravity bends light.
        </p>
        <p className="singularity-featured-description">
          A browser-native black hole laboratory. Explore Kerr orbits, tidal
          disruption, glowing accretion plasma, and gravitational lensing in
          real time.
        </p>
        <div className="singularity-featured-stack">
          <span>JavaScript</span>
          <span>WebGL 2</span>
          <span>GLSL ES 3.00</span>
          <span>C++ → JS port</span>
          <span>Powered by Unemployment</span>
          <span>Also Powered by Tung Tung Tung Sahur</span>
          <span>Also Known as Black Bool, Lubang Ngawi</span>
        </div>
        <Link to="/singularity" className="singularity-featured-link">
          ENTER THE SIMULATION <b>↗</b>
        </Link>
      </div>
      <Link
        to="/singularity"
        aria-label="Open the interactive Singularity simulation"
        className="singularity-featured-art"
      >
        <img
          src="/Images/Black Hole.png"
          alt="Singularity black hole WebGL simulation preview"
          className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-105"
        />
        <span className="singularity-featured-art-label">LIVE FIELD</span>
      </Link>
    </article>
  );
}
