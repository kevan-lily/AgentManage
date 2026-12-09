// 注册 '@/ → src/' 别名解析（配合 alias-loader.mjs）
// 注意：register 的第二参数必须是「父 URL」而不是目录字符串；
// 旧写法 pathToFileURL('./scripts/', import.meta.url) 误传了两参（pathToFileURL 只收一参），
// 且相对路径会按 cwd 解析，从非项目根目录启动时别名失效。改为基于本文件位置的 URL。
import { register } from 'node:module'

register('./alias-loader.mjs', new URL('./alias-loader.mjs', import.meta.url))
