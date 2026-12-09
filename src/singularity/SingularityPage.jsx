import { Link } from "react-router-dom";
import PortfolioPageLayout, { Reveal } from "../components/PortfolioPageLayout";
import SingularityExperience from "./SingularityExperience";

export default function SingularityPage() {
  return (
    <PortfolioPageLayout
      number="01"
      label="Featured interactive project"
      title="Singularity"
      accent="Where gravity bends light."
      description="An interactive black hole laboratory exploring Kerr orbital dynamics, accretion plasma, tidal disruption, and gravitational lensing — running directly in the browser."
    >
      <Reveal className="mb-8 flex flex-wrap items-center justify-between gap-5 border-y border-white/10 py-5">
        <div className="flex flex-wrap gap-x-7 gap-y-3 text-[10px] font-bold uppercase tracking-[0.15em] text-neutral-500">
          <span>
            <b className="mr-2 text-yellow-400">01</b> JavaScript
          </span>
          <span>
            <b className="mr-2 text-yellow-400">02</b> WebGL 2
          </span>
          <span>
            <b className="mr-2 text-yellow-400">03</b> GLSL ES 3.00
          </span>
          <span>
            <b className="mr-2 text-yellow-400">04</b> C++ source port
          </span>
        </div>
        <Link
          to="/portfolio"
          className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400 transition-colors hover:text-yellow-400"
        >
          Back to all projects ↗
        </Link>
      </Reveal>

      <Reveal>
        <SingularityExperience />
      </Reveal>

      <Reveal className="mt-12 grid gap-8 border-t border-white/10 pt-8 md:grid-cols-[0.8fr_1.2fr]">
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.18em] text-yellow-400">
            ABOUT THE PROJECT
          </span>
          <h2 className="mt-4 text-3xl font-semibold tracking-[-0.06em] text-[#F0EEE8]">
            A physics sandbox, not a static render.
          </h2>
        </div>
        <div className="space-y-4 text-sm leading-8 text-neutral-400">
          <p>
            Singularity brings the original C++ simulation logic into a
            browser-native JavaScript engine. Its orbital bodies are advanced
            with Kerr geodesics and adaptive Runge–Kutta integration, while the
            accretion disk and corona are rendered with procedural GLSL shaders.
          </p>
          <p>
            The disk-lensing pass traces backward Schwarzschild photon paths and
            reconstructs the lensed disk from an isolated source buffer. Planet
            lensing remains a separate compositing pass so foreground bodies are
            not erased by the black-hole shadow.
          </p>
          <p className="text-xs text-neutral-600">
            The disk ray tracer uses a Schwarzschild null-geodesic model; the
            spin term is a visual asymmetry cue rather than a full Kerr
            photon-geodesic solution, matching the original simulation's
            documented model.
          </p>
        </div>
      </Reveal>
    </PortfolioPageLayout>
  );
}
