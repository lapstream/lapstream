"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const { decodeImageData, pngSize, removeImages, copyImage } = require("./imageFiles");
const { byId } = require("./shared");

// An event's logo and sponsors for the overlays (raceStore/branding.js), edited on the Events
// page's Images view. Each image is a PNG the page has already scaled down
// (frontend/components/events/eventImages.js); its
// natural size is read from the file here, so the overlays' layout always matches it. The active
// event's are on the feed as `event.logo` and `event.sponsors`, so a change to them republishes
// the event. Admin only: no line in access.js, except the images under /media, which OBS reads.
module.exports = function createBrandingRouter(deps) {
  const { raceStore, syncEventState, eventLogoDir, sponsorLogoDir } = deps;
  const router = express.Router();
  router.use(["/api/events/:id/logo", "/api/events/:id/sponsors", "/api/sponsors"], express.json({ limit: "20mb" }));

  // Republishes the event when it is the active one, whose overlays draw these.
  const republish = (eventId) => {
    if (eventId === raceStore.resolveEventId()) syncEventState(raceStore.getEvent(eventId));
  };

  // Writes a page's PNG as <dir>/<id>.png and returns its natural size.
  const storePng = (dir, id, imageData) => {
    const { buffer } = decodeImageData(imageData, ["png"]);
    const size = pngSize(buffer);
    fs.writeFileSync(path.join(dir, `${id}.png`), buffer);
    return size;
  };

  const requireEvent = (id) => {
    if (!raceStore.getEvent(id)) throw Object.assign(new Error("Event not found"), { status: 404, code: "NOT_FOUND" });
  };
  const requireSponsor = (id) => {
    const sponsor = raceStore.getSponsor(id);
    if (!sponsor) throw Object.assign(new Error("Sponsor not found"), { status: 404, code: "NOT_FOUND" });
    return sponsor;
  };

  // The event's logo and sponsors, as the Events page's Images view edits them.
  router.get(
    "/api/events/:id/branding",
    byId("event", (id) => {
      requireEvent(id);
      return { logo: raceStore.getEventLogo(id), sponsors: raceStore.listSponsors(id) };
    })
  );

  router
    .route("/api/events/:id/logo")
    .put(
      byId("event", (id, body) => {
        requireEvent(id);
        const logo = raceStore.setEventLogo(id, storePng(eventLogoDir(), id, body.imageData));
        republish(id);
        return logo;
      })
    )
    .delete(
      byId("event", (id) => {
        requireEvent(id);
        raceStore.removeEventLogo(id);
        removeImages(eventLogoDir(), id);
        republish(id);
        return { success: true };
      })
    );

  // A new sponsor, last in the row, from its name and logo. The logo is read before the row is
  // written, as the file is named by the row's id.
  router.post(
    "/api/events/:id/sponsors",
    byId("event", (id, body) => {
      requireEvent(id);
      const { buffer } = decodeImageData(body.imageData, ["png"]);
      const sponsor = raceStore.createSponsor(id, { name: body.name, ...pngSize(buffer) });
      fs.writeFileSync(path.join(sponsorLogoDir(), `${sponsor.id}.png`), buffer);
      republish(id);
      return sponsor;
    })
  );

  // The sponsors in a new order: `ids`, each of the event's once.
  router.put(
    "/api/events/:id/sponsors/order",
    byId("event", (id, body) => {
      requireEvent(id);
      const sponsors = raceStore.reorderSponsors(id, body.ids);
      republish(id);
      return sponsors;
    })
  );

  router
    .route("/api/sponsors/:id")
    // A new name, a new logo, or both.
    .put(
      byId("sponsor", (id, body) => {
        const { eventId } = requireSponsor(id);
        const size = body.imageData === undefined ? {} : storePng(sponsorLogoDir(), id, body.imageData);
        const sponsor = raceStore.updateSponsor(id, { name: body.name, ...size });
        republish(eventId);
        return sponsor;
      })
    )
    .delete(
      byId("sponsor", (id) => {
        const { eventId } = requireSponsor(id);
        raceStore.deleteSponsor(id);
        removeImages(sponsorLogoDir(), id);
        republish(eventId);
        return { success: true };
      })
    );

  return router;
};

// Copies event `from`'s logo and sponsors' images to event `to`, whose rows duplicating the event
// made in the same order (raceStore.copyBranding).
module.exports.copyBrandingImages = ({ raceStore, eventLogoDir, sponsorLogoDir }, from, to) => {
  copyImage(eventLogoDir(), from, to);
  const copies = raceStore.listSponsors(to);
  raceStore.listSponsors(from).forEach((sponsor, idx) => copyImage(sponsorLogoDir(), sponsor.id, copies[idx].id));
};

// Removes a deleted event's logo and sponsors' images, given its sponsors from before the delete.
module.exports.removeBrandingImages = ({ eventLogoDir, sponsorLogoDir }, eventId, sponsors) => {
  removeImages(eventLogoDir(), eventId);
  sponsors.forEach((sponsor) => removeImages(sponsorLogoDir(), sponsor.id));
};
