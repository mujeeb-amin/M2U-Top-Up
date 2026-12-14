M2U tablet responsive fix v1

Scope: CSS only, 721-1024 CSS pixels. Existing mobile and desktop rules unchanged.
Fixes header wrapping and moves search to a second row; dashboard cards use two columns.
Does not hide document overflow or weaken the browser assertion.

Extract all files together. From the extracted folder:
powershell -ExecutionPolicy Bypass -File .\Apply-Responsive-Fix.ps1

Default project path: C:\xampp\htdocs\m2u-topup
Optional -ProjectRoot parameter for other paths.
The installer appends CSS after creating and verifying a backup in LOCALAPPDATA.
To undo, copy the printed backup styles.css over frontend\src\styles.css
(only if no subsequent edits need to be preserved).

Verification: 30 static Chromium layout fixture cases passed with the December 9 source CSS,
English/Pashto/Dari-like labels, LTR/RTL, 721/768/820/950/1024px, sidebar open/collapsed.
Not a full application browser test. Windows PowerShell installer not executed here.
Run the existing release QA with -Browser on your machine.
