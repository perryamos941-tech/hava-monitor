# HAVA Monitor V0.2
非官方朗天峰社區發展及工程監察平台。OpenStreetMap / Leaflet，1、3、5公里監察，無 EM&A 數據。監察中心暫採 OSM way 842398653 的近似中心 22.43761, 114.0303。

## 啟用
Settings > Pages > Build and deployment > Source 選 GitHub Actions。Actions > Hourly public data sync > Run workflow。
每小時第17分鐘檢查；定時工作可能延遲。政府發布頻率不等於網站同步頻率。

## 限制
CNP、XP、道路、供水、EIA/EP/公眾查閱適配器須首次實際同步驗收。TPB、BD、CEDD、HA 暫提供官方入口，並未完成自動擷取。區域文字匹配不能當作精確定位。許可證不等於施工中；沒有許可證紀錄不等於沒有工程。地下電纜以 XP 文字分類，不包含所有中電停電及維修。EIA 入口頁不保證完整歷史或分頁覆蓋。未能接駁的來源會顯示錯誤，保留舊資料。無虛構工程。
公開網站只處理政府公開資料；第三方底圖和 CDN 會收到一般網絡請求。

## V0.2
CNP 使用香港日期判斷許可證有效、即將生效、過期及未確認（不代表施工狀態）。XP 和 WSD 優先嘗試官方 CSDI 地理服務，失敗才使用原有 JSON/CSV；保留 HTTPS 驗證。EIA 新版 HTML 解析最多三頁，並非完整登記冊。指定 CEDD、TPB 及 EPD 頁面變更監察及官方參考入口不等於全區自動規劃資料庫。未核實座標不顯示圖釘。中心座標暫保留 V0.1 設定，尚未獨立核實。所有新來源須以實際 Actions 結果驗收。
