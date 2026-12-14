const AppError = require('../utils/AppError');

// validate({ body: schema, query: schema, params: schema }) using zod.
// Parsed (and coerced/trimmed) values replace the raw request values.
const validate = (schemas) => (req, res, next) => {
  for (const key of ['params', 'query', 'body']) {
    if (!schemas[key]) continue;
    const result = schemas[key].safeParse(req[key] ?? {});
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue.path.join('.');
      throw new AppError(400, issue.message, 'VALIDATION_ERROR', {
        field,
        issues: result.error.issues.map((item) => ({ field: item.path.join('.'), message: item.message })),
      });
    }
    if (key === 'query') {
      // Express 5 exposes req.query as a getter; store the parsed copy separately.
      req.validatedQuery = result.data;
    } else {
      req[key] = result.data;
    }
  }
  next();
};

module.exports = validate;
