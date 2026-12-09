import { useLayoutEffect, useRef, useState, useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";

import Home from "./Home";
import Identity from "./Identity";
import Portfolio from "./Portfolio";
import SingularityPage from "./singularity/SingularityPage";
import Certificate from "./Certificate";
import Contact from "./Contact";
import "../src/components/RedirectingLoader.css";

const ROWS = 12;
const COLUMNS = 11;
const COLORS = ["#FACC15", "#EAB308", "#FDE047", "#D6A500"];
const ease = [0.22, 1, 0.36, 1];

const bricks = Array.from({ length: ROWS * COLUMNS }, (_, index) => ({
  row: Math.floor(index / COLUMNS),
  col: index % COLUMNS,
}));

function RedirectingLoader() {
  return (
    <motion.div
      className="redirect-loader"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <div className="redirect-speeder">
        <span className="redirect-speeder-lines">
          <span />
          <span />
          <span />
          <span />
        </span>

        <div className="redirect-base">
          <span>
            <span className="redirect-face" />
          </span>
        </div>
      </div>

      <div className="redirect-longfazers">
        <span />
        <span />
        <span />
        <span />
      </div>

      <h1>Redirecting</h1>
    </motion.div>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  const previousPath = useRef(location.pathname);

  const [isLoading, setIsLoading] = useState(false);

  useLayoutEffect(() => {
    if (previousPath.current !== location.pathname) {
      previousPath.current = location.pathname;

      window.scrollTo(0, 0);
      setIsLoading(true);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!isLoading) return;

    const timer = window.setTimeout(() => {
      setIsLoading(false);
    }, 1400);

    return () => window.clearTimeout(timer);
  }, [isLoading, location.pathname]);

  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.28, ease }}
          className="min-h-screen w-full"
        >
          <Routes location={location}>
            <Route path="/" element={<Home />} />
            <Route path="/identity" element={<Identity />} />
            <Route path="/portfolio" element={<Portfolio />} />
            <Route path="/singularity" element={<SingularityPage />} />
            <Route path="/certificate" element={<Certificate />} />
            <Route path="/contact" element={<Contact />} />
          </Routes>
        </motion.div>
      </AnimatePresence>

      <AnimatePresence>
        {isLoading && <RedirectingLoader key="redirect-loader" />}
      </AnimatePresence>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AnimatedRoutes />
    </BrowserRouter>
  );
}
