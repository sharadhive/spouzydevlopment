const express = require('express');
const router = express.Router();
const eventService = require('../services/event.service');

// Public Webinars & Trainings listing (upcoming + past, strictly no-cache for instant lifecycle updates)
router.get('/', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-cache');
    const data = await eventService.listPublic({
      type: req.query.type,
      mode: req.query.mode
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Eligible upcoming events for the right-side announcement popup
router.get('/popup', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-cache');
    const data = await eventService.listPopupEvents();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Shareable public event detail by slug
router.get('/:slug', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-cache');
    const event = await eventService.getPublicBySlug(req.params.slug);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found or no longer available.' });
    }
    res.json({ success: true, data: event });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
