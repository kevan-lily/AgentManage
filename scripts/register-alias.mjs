// 注册 '@/ → src/' 别名解析（配合 alias-loader.mjs）
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'

register('./alias-loader.mjs', pathToFileURL('./scripts/', import.meta.url))
