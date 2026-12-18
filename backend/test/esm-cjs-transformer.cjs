const ts = require('typescript');

module.exports = {
  process(sourceText, sourcePath) {
    const sanitized = sourceText
      .replace(/const\s+require\s*=\s*createRequire\(import\.meta\.url\);?/g, '')
      .replace(/import\.meta\.url/g, 'require("node:url").pathToFileURL(__filename).href');

    const result = ts.transpileModule(sanitized, {
      fileName: sourcePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        allowJs: true,
        esModuleInterop: true,
      },
    });

    return {
      code: result.outputText,
    };
  },
};
