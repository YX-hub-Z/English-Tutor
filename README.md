# English Tutor

English Tutor 是一款以英语视频为学习材料的桌面端英语学习软件。导入英语视频和字幕后，可以边看边查词，也可以根据视频内容生成题目、进行考试与复习，并记录学习数据。

## 主要功能

- 视频库：导入并缓存多个视频，自动记住上次观看位置
- 字幕：支持导入字幕文件，也支持从视频音频自动识别并生成英文字幕
- 字幕翻译：生成中文字幕，支持中文、英文、中英字幕显示
- 点词查词：点击任意单词查看音标、分类释义、考试词汇等级、短语、例句和派生词
- 生词本：记录点击过的单词、查询次数、加入日期和掌握状态，支持单词表与单词检测
- AI 出题：使用用户自己的 AI API Key，根据视频字幕生成练习题或阅读理解
- 题目考试：每个视频的题目按专辑管理，记录首次考试情况和正确率
- 题目复习：每次复习随机打乱选项顺序，按选项内容统计正确率和各选项选择次数
- 学习记录：记录学习时长、题目正确率，并按学习计划提醒复习
- 个性化：支持多套界面主题、字幕字号、全屏模式、窗口最小化与放大缩小
- 数据与设置：支持修改存储位置和清理缓存，打包为 Windows 安装程序

## 技术栈

- Electron Forge
- Vite
- React + TypeScript
- @huggingface/transformers（语音识别与英译中翻译）
- ffmpeg-static（从视频提取音频）
- electron-builder + NSIS（Windows 安装包）

## 本地运行

需要先安装 Node.js（建议使用较新的 LTS 版本）。

```powershell
npm install
npm start
```

## 打包 Windows 安装包

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
npm run package
npx electron-builder --win nsis --prepackaged "out/English Tutor-win32-x64" --config electron-builder.yml
```

生成的安装包位于 `out-installer/` 目录。

## 模型与数据

- 首次生成字幕或翻译字幕时，需要联网下载语音识别模型或翻译模型，之后会缓存在本地。
- AI 出题功能需要在软件设置中填写自己的 AI API Key。
- 软件数据默认保存在 Electron 的用户数据目录中（Windows 下通常为 `%APPDATA%\English Tutor`），可在软件设置中查看和调整存储位置。

## 许可证

本项目使用 MIT License，详见 [LICENSE](LICENSE)。
