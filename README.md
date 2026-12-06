# Inventro

Inventro is a mobile accessories store that runs offline on Windows. A customer buys a product, staff prepare the order, and the administrator can follow the same transaction through the stock ledger and sales report. The desktop app bundles its own React interface, Python service and SQLite database.

**[Download the Windows x64 installer](https://github.com/maszwp/Inventro/releases/latest/download/Inventro-Setup.exe)** · [English presenter handbook (PDF)](https://github.com/maszwp/Inventro/releases/download/v2.0.0/Inventro-Presenter-Guide.pdf) · [Release notes and source archives](https://github.com/maszwp/Inventro/releases)

![Inventro dashboard showing a completed two-case sale for TRY 499.80, a fulfilment queue and current stock alerts](docs/dashboard.png)

## Try a sale

Install on Windows 10 or 11 x64 and open **Inventro** from the Start menu or desktop. The storefront opens directly with 20 fictional products across six categories. English is the default language and Turkish is available from the language switch.

1. Open **Phone Cases → Clear Silicone Case**, sign in as the sample customer and add two cases to the cart.
2. Select **Checkout**, confirm the delivery details and choose **Simulate successful payment**. On a fresh store, the two cases cost TRY 499.80 and the stock count falls from 42 to 40.
3. Use **Team sign in** to find that order in **Customer orders** as an administrator or in **Order queue** as staff. Close and reopen the app to see the saved order.

| Demo role | Email | Demo password |
| --- | --- | --- |
| Customer | `customer@store.test` | `Customer123` |
| Order staff | `staff@store.test` | `Staff12345` |
| Administrator | `admin@store.test` | `Admin12345` |

These are sample accounts for the offline store. Payments are simulated. Each Windows user has a separate local store.

## How it works

| Component | Implementation |
| --- | --- |
| Storefront and workspaces | React, TypeScript, Vite and Tailwind CSS. Customers manage carts and track orders, staff advance fulfilment, and administrators manage inventory, purchasing and reports. |
| Business rules | Flask validates roles, order transitions and procurement receipts. A successful payment rechecks stock inside a SQLite write transaction and records the balance change. |
| Windows application | Electron loads the bundled assets and passes API requests to a private CPython process. The application stores data in `%LOCALAPPDATA%\InventroDesktop\data\store.db`. |
| Optional shared web store | The hosted client and Flask service share an origin behind Waitress and Caddy. Browsers connected to the same deployment use a common database. Desktop demo data stays on its originating device. |

## Run from source

On Windows, use a full x64 installation of Python 3.12, Node.js 24 and pnpm 11. Run the following in PowerShell from the repository root.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m pytest -q backend\tests
Set-Location frontend
pnpm.cmd install --frozen-lockfile
pnpm.cmd run build
Set-Location ..
```

In the first terminal, seed the development database and start Flask.

```powershell
Set-Location backend
..\.venv\Scripts\python.exe -m flask --app run:app seed
..\.venv\Scripts\python.exe -m flask --app run:app run --host 127.0.0.1 --port 5000
```

In a second terminal at the repository root, start the frontend.

```powershell
Set-Location frontend
pnpm.cmd exec vite --host 127.0.0.1 --port 5173 --strictPort
```

Open the [local storefront](http://127.0.0.1:5173/#shop) or the [team workspace](http://127.0.0.1:5173/#overview).

## Build the Windows installer

From the prepared repository root, run the command below on Windows x64. The builder uses Windows PowerShell, curl.exe and the .NET Framework 4.x C# compiler, and downloads verified Electron and resource-editor packages on the first build.

```powershell
.\.venv\Scripts\python.exe package-windows\offline\build.py
```

The resulting file is `release\Inventro-Setup.exe`. The builder type-checks the UI, generates a fresh sample database and checks the bundled service before compiling the installer.

## Project references

- The [API reference](backend/docs/API.md), [database design](backend/docs/DATABASE.md) and [test guide](backend/docs/TESTING.md) cover 57 API operations, 14 tables and 84 backend tests.
- The [Windows acceptance test](package-windows/offline/test-installed.cjs) exercises an installed copy offline, including purchase, restart, stock persistence and staff fulfilment.
- The [deployment sources](deployment/) cover the optional shared web service and device demo. The [Android wrapper](package-android/) is an additional prototype. Windows is the edition verified on the team's laptops.

Developed as a university team project for SWE307 Software Systems Analysis and Design at Istinye University.
