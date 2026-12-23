# STAR BREAKER｜星際打磚塊

復古像素風 2D 街機打磚塊遊戲，使用 **Phaser 3** 作為遊戲核心，並使用 **PixiJS 8** 繪製獨立粒子特效圖層。

## 技術
- Vite：開發伺服器與打包
- Phaser 3：遊戲場景、物理、碰撞、輸入與關卡
- PixiJS 8：獨立粒子特效圖層
- JavaScript / CSS / HTML

## 本機啟動
```bash
npm install
npm run dev
```

正式建置：
```bash
npm run build
npm run preview
```

## 操作方式
- 鍵盤：← / → 或 A / D
- 滑鼠：移動控制飛船
- 手機：使用遊戲下方左右按鈕
- Space：發射能量球
- Esc：暫停
- 遊戲結束：選擇再次挑戰

## 遊戲功能
- 分數、生命值與關卡
- 磚塊碰撞與反彈
- 關卡遞增與速度提升
- 暫停、繼續、重新開始
- 音效與 PixiJS 粒子特效
- 桌面與手機響應式操作

## 架構說明
Phaser 負責遊戲主畫布與物理邏輯；PixiJS 負責獨立的特效畫布。兩者不共用或爭奪同一個 Canvas，避免渲染與輸入衝突。
