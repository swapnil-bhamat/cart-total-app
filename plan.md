# Cart Total App

## Goal

- To create a mobile application that allows users to scan product labels, extract relevant information using OCR and AI, manage their shopping budget, and keep track of their purchases in an organized manner.

## User Flow

-> User open app
-> Ask user to start new session or continue previous session.
-> Camera captures label image.
-> If permission not granted, ask user to grant camera permission.
-> Show preview of captured image
-> Ask user to enter quantity (default 1)
-> User can retake photo if needed.
-> Once quantity is confirmed, app processes image with OCR (Offline reader + AI for double-check if enabled) in background.
-> Set default budget to 5k if not updated by user.
-> Images are processed in order of capture, but user can continue scanning without waiting for processing to finish.
-> Show user budget on home screen and running total of scanned items.
-> In cart list user can see item name, price, MRP, offers, quantity, and total price for each item.
-> Some items are in different units (e.g., kg, g, l, ml). So in label it will be like wheat 15 ruppes per kg, but user bought 2 kg, so total price will be 30 rupees. App will calculate total price based on quantity and unit price.
-> give mordern UI with clear buttons for "Scan", "Add item", "History", and "Settings".
-> Optional AI double-check if enabled.
-> Optional Google Drive backup & sync if connected.
-> User can view shopping history and monthly totals.
-> User can edit or delete items from the cart. User can also clear the entire cart if needed.
-> During editing, if user changes quantity or price, app will recalculate total price accordingly.
-> If text extraction fails or in progress then show preview of captured image with a message "Processing..." or "Failed to read text, please retake photo".
-> If captured image is not clear, app will show a message "Image not clear, please retake photo".
-> If preview of captured image is in process but user want to change quantity or unit price, app will allow user to change quantity and continue processing in background.
