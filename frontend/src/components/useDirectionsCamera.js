import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { point, setOptions } from "leaflet";

function leafletCamera(map) {
  return {
    resize: () => map.invalidateSize({ animate: false }),
    view: () => {
      const { lat, lng } = map.getCenter();
      return { center: [lat, lng], zoom: map.getZoom() };
    },
    restore: ({ center, zoom }) => map.setView(center, zoom, { animate: false }),
    fit: (points, padding) => map.fitBounds(points, {
      paddingTopLeft: [padding.left, padding.top],
      paddingBottomRight: [padding.right, padding.bottom],
      maxZoom: map.getMaxZoom(),
      animate: false,
    }),
    zoomBy: (delta) => map.setZoom(map.getZoom() + delta, { animate: false }),
    follow: (position, padding, { zoom = map.getZoom() }) => {
      const offset = point((padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2);
      map.setView(map.unproject(map.project(position, zoom).subtract(offset), zoom), zoom, { animate: false });
    },
  };
}

function controlsPadding(controls, contractor, following = false) {
  const frame = controls.getBoundingClientRect();
  const top = controls.querySelector(".report-route-top")?.getBoundingClientRect();
  const bottom = controls.querySelector(".report-route-bottom")?.getBoundingClientRect();
  const padding = {
    top: top ? Math.ceil(top.bottom - frame.top + 8) : 0,
    bottom: bottom ? Math.ceil(frame.bottom - bottom.top + 8) : 0,
    left: 16,
    right: 16,
  };
  if (contractor) {
    // Keep the pin clear of the header and leave room for the road ahead.
    const space = Math.max(0, frame.height - padding.top - padding.bottom);
    padding.top += following ? Math.round(space * .32) : Math.min(38, Math.floor(space / 4));
    padding.bottom += Math.min(16, Math.floor(space / 6));
    padding.left = padding.right = 32;
    if (!following && frame.width < 680) padding.right = 78;
  }
  return padding;
}

export function useDirectionsCamera({ map, controlsRef, route, destination, position, heading, tracking, arrived, contractor }) {
  const leaflet = useMemo(() => leafletCamera(map), [map]);
  const active = useRef(leaflet);
  const mode = useRef("initial");
  const lastRoute = useRef(null);
  const lastPosition = useRef(null);
  const wasTracking = useRef(false);
  const beforeOverview = useRef(null);
  const [orientation, setOrientation] = useState("heading");
  const [tilted, setTilted] = useState(false);
  const bearing = orientation === "heading" ? heading : orientation === "north" ? 0 : undefined;
  const pitch = route?.mode === "walk" ? 20 : 45;
  const current = useRef(null);
  useLayoutEffect(() => {
    current.current = { route, destination, position, bearing, tracking, arrived, pitch };
  }, [route, destination, position, bearing, tracking, arrived, pitch]);

  const fit = useCallback(() => {
    const { route, destination } = current.current;
    if (!route) return;
    active.current.fit([...route.points, route.origin, destination], controlsPadding(controlsRef.current, contractor));
  }, [contractor, controlsRef]);

  const follow = useCallback((view = {}) => {
    const { position, bearing, tracking, arrived, destination, pitch } = current.current;
    if (!position) return;
    if (arrived) {
      active.current.fit([position, destination], controlsPadding(controlsRef.current, contractor));
      return;
    }
    if (!tracking) return;
    const settings = contractor ? view : { zoom: Math.max(17, active.current.view().zoom), pitch };
    active.current.follow(position, controlsPadding(controlsRef.current, contractor, true), { bearing, ...settings });
  }, [contractor, controlsRef]);

  const reflow = useCallback(() => {
    active.current.resize();
    if (mode.current === "overview" || mode.current === "preview" || mode.current === "initial-live") fit();
    if (mode.current === "following" || mode.current === "arrived") follow();
  }, [fit, follow]);

  useLayoutEffect(() => {
    const { maxBounds, minZoom, zoomSnap } = map.options;
    const original = leaflet.view();
    map.stop();
    map.setMaxBounds(null);
    map.setMinZoom(undefined);
    setOptions(map, { zoomSnap: 0 });
    return () => {
      setOptions(map, { zoomSnap });
      map.setMaxBounds(maxBounds ?? null);
      map.setMinZoom(minZoom);
      leaflet.restore(original);
    };
  }, [leaflet, map]);

  useLayoutEffect(() => {
    const starting = contractor && tracking && !wasTracking.current;
    wasTracking.current = tracking;
    if (arrived) {
      mode.current = "arrived";
      follow();
      return;
    }
    if (!route) {
      lastRoute.current = null;
      beforeOverview.current = null;
      mode.current = "initial";
      return;
    }
    const previous = lastRoute.current;
    lastRoute.current = route;
    if (tracking && (starting || mode.current === "preview")) {
      mode.current = "following";
      lastPosition.current = position;
      beforeOverview.current = null;
      follow(contractor ? { zoom: route.mode === "walk" ? 18 : 17, pitch } : {});
    } else if (!previous) {
      mode.current = tracking ? "initial-live" : "preview";
      lastPosition.current = position;
      active.current.resize();
      fit();
    } else if (previous !== route && (mode.current === "overview" || mode.current === "preview")) {
      fit();
    }
    if (position !== lastPosition.current && (mode.current === "initial-live" || mode.current === "following")) {
      mode.current = "following";
      follow();
    }
    lastPosition.current = position;
  }, [contractor, fit, follow, tracking, arrived, position, route, pitch]);

  // Compass readings can change without a GPS fix, including while standing still.
  useLayoutEffect(() => {
    if (contractor && tracking && mode.current === "following" && bearing != null) {
      active.current.rotate?.(bearing);
    }
  }, [bearing, contractor, tracking]);

  const hasRoute = Boolean(route);
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    const observer = new ResizeObserver(reflow);
    observer.observe(controls);
    controls.querySelectorAll(".report-route-top, .report-route-bottom").forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [controlsRef, hasRoute, reflow]);

  const switchTo = useCallback((camera = leaflet) => {
    if (active.current === camera) return;
    let view;
    try {
      view = active.current.view();
    } catch {
      view = leaflet.view();
    }
    active.current = camera;
    camera.resize();
    camera.restore(view);
    if (mode.current === "overview" || mode.current === "preview" || mode.current === "initial-live") fit();
    if (mode.current === "following" || mode.current === "arrived") follow({ pitch: view.pitch ?? current.current.pitch });
  }, [fit, follow, leaflet]);

  const pause = useCallback(() => { mode.current = "paused"; }, []);
  const overview = () => {
    if (current.current.tracking) beforeOverview.current ??= active.current.view();
    mode.current = "overview";
    fit();
  };
  const recenter = (north = false) => {
    const { zoom, pitch } = beforeOverview.current ?? {};
    beforeOverview.current = null;
    setOrientation(north ? "north" : "heading");
    mode.current = "following";
    follow({ bearing: north ? 0 : heading, ...(zoom != null && { zoom, pitch }) });
  };
  const view = () => active.current.view();
  return {
    switchTo, pause, overview, view, recenter: () => recenter(),
    start: () => setOrientation("heading"),
    onRotate: () => setOrientation("manual"),
    onMoveEnd: () => { if (mode.current === "following") follow(); },
    northUp: orientation === "north",
    toggleNorth: () => recenter(orientation !== "north"),
    zoomBy: (delta) => active.current.zoomBy(delta),
    tilted, setTilted,
    togglePitch: () => active.current.setPitch?.(tilted ? 0 : pitch),
  };
}
