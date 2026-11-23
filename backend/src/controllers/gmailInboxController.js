import * as gmailInboxService from '../services/gmailInboxService.js';

export async function review(req, res, next) {
  try {
    res.json(await gmailInboxService.review(req.user, req.query.email));
  } catch (error) {
    next(error);
  }
}

export async function sync(req, res, next) {
  try {
    res.json(await gmailInboxService.sync(req.user, req.body?.email));
  } catch (error) {
    next(error);
  }
}
