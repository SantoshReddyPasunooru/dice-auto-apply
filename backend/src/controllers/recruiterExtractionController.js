import * as recruiterExtractionService from '../services/recruiterExtractionService.js';

export async function extract(req, res, next) {
  try {
    res.json(await recruiterExtractionService.extract(req.user, req.body?.email || req.query.email));
  } catch (error) {
    next(error);
  }
}
