// Helper for test_export.py: evaluates a model JSON on rows with the browser evaluator.
//   tsx js_predict.ts <model.json> <rows.json>  -> prints JSON probabilities
import { readFileSync } from 'node:fs'
import { predict, validate } from '../../../packages/core/src/model'

const [modelPath, rowsPath] = process.argv.slice(2)
const model = validate(JSON.parse(readFileSync(modelPath!, 'utf8')))
const rows = JSON.parse(readFileSync(rowsPath!, 'utf8')) as number[][]
process.stdout.write(JSON.stringify(rows.map((r) => predict(model, r))))
