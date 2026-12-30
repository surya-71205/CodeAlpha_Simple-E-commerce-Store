const CART_KEY = 'simple_store_cart';

// Format numeric INR amounts cleanly (e.g., ₹1,299)
function formatINR(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(amount);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Cart persistence helpers
function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateNavCount();
}

function updateNavCount() {
  const el = document.getElementById('nav-cart-count');
  if (!el) return;
  const count = loadCart().reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
  el.textContent = String(count);
}

function addToCart(product, qtyToAdd) {
  const cart = loadCart();
  const existing = cart.find((item) => item.id === product.id);
  const currentQty = existing ? existing.qty : 0;
  const nextQty = Math.min(product.stock, currentQty + qtyToAdd);

  if (product.stock < 1 || nextQty <= currentQty) {
    return false;
  }

  if (existing) {
    existing.qty = nextQty;
  } else {
    cart.push({ id: product.id, qty: nextQty });
  }
  saveCart(cart);
  return true;
}

function showStatus(message, isError = false) {
  const banner = document.getElementById('status-banner');
  if (!banner) return;
  banner.textContent = message;
  banner.classList.toggle('is-error', isError);
  banner.hidden = false;
}

async function fetchProducts() {
  const res = await fetch('/api/products');
  if (!res.ok) throw new Error('Unable to load products.');
  return res.json();
}

// Page 1: Catalog grid (/)
async function initCatalogPage(gridEl) {
  try {
    const products = await fetchProducts();
    if (!products.length) {
      gridEl.innerHTML = '<p class="muted">No products available.</p>';
      return;
    }

    gridEl.innerHTML = products
      .map((p) => {
        const outOfStock = p.stock < 1;
        return `
          <article class="card">
            <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" width="320" height="240">
            <h2>
              <a class="card-link" href="/product.html?id=${encodeURIComponent(p.id)}">
                ${escapeHtml(p.name)}
              </a>
            </h2>
            <p class="card-meta">
              <span class="price">${formatINR(p.price)}</span>
              <span class="stock-text${outOfStock ? ' out' : ''}">
                ${outOfStock ? 'Out of stock' : `${p.stock} in stock`}
              </span>
            </p>
            <footer>
              <button
                type="button"
                class="btn add-btn"
                data-id="${escapeHtml(p.id)}"
                ${outOfStock ? 'disabled' : ''}
              >
                ${outOfStock ? 'Out of stock' : 'Add to Cart'}
              </button>
            </footer>
          </article>
        `;
      })
      .join('');

    const productMap = new Map(products.map((p) => [p.id, p]));
    gridEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.add-btn');
      if (!btn) return;
      const product = productMap.get(btn.dataset.id);
      if (!product) return;

      if (addToCart(product, 1)) {
        showStatus(`Added "${product.name}" to your cart.`);
      } else {
        showStatus(`Maximum available stock for "${product.name}" is already in your cart.`, true);
      }
    });
  } catch (err) {
    gridEl.innerHTML = '<p class="muted">Could not load products. Please refresh.</p>';
    showStatus(err.message, true);
  }
}

// Page 2: Product details (/product.html?id=...)
async function initProductPage(detailEl) {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    detailEl.innerHTML = '<p class="muted">No product ID provided.</p>';
    return;
  }

  try {
    const res = await fetch(`/api/products/${encodeURIComponent(id)}`);
    if (!res.ok) {
      detailEl.innerHTML = '<p class="muted">Product not found.</p>';
      return;
    }
    const product = await res.json();
    document.title = `${product.name} | Everyday Goods`;

    const outOfStock = product.stock < 1;
    detailEl.innerHTML = `
      <div class="detail-layout">
        <img class="detail-image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" width="320" height="240">
        <div>
          <p class="detail-category">${escapeHtml(product.category)}</p>
          <h1>${escapeHtml(product.name)}</h1>
          <p class="detail-price">${formatINR(product.price)}</p>
          <p class="stock-text${outOfStock ? ' out' : ''}">
            ${outOfStock ? 'Out of stock' : `Available stock: ${product.stock}`}
          </p>
          <p class="detail-desc">${escapeHtml(product.description)}</p>
          <div class="detail-actions">
            <div class="qty-field">
              <label for="detail-qty">Quantity</label>
              <input
                id="detail-qty"
                type="number"
                min="1"
                max="${Math.max(1, product.stock)}"
                value="1"
                ${outOfStock ? 'disabled' : ''}
              >
            </div>
            <button id="detail-add-btn" type="button" class="btn" ${outOfStock ? 'disabled' : ''}>
              ${outOfStock ? 'Out of stock' : 'Add to Cart'}
            </button>
          </div>
        </div>
      </div>
    `;

    const addBtn = document.getElementById('detail-add-btn');
    const qtyInput = document.getElementById('detail-qty');
    if (addBtn && qtyInput) {
      addBtn.addEventListener('click', () => {
        const qty = Math.max(1, Math.min(product.stock, parseInt(qtyInput.value, 10) || 1));
        qtyInput.value = String(qty);
        if (addToCart(product, qty)) {
          showStatus(`Added ${qty} x "${product.name}" to your cart.`);
        } else {
          showStatus(`Cannot add more than ${product.stock} of "${product.name}".`, true);
        }
      });
    }
  } catch (err) {
    detailEl.innerHTML = '<p class="muted">Failed to load product details.</p>';
    showStatus(err.message, true);
  }
}

// Accessible post-interaction validation sync (mirrors :user-invalid to aria-invalid & aria-describedby)
function setupFormValidation(form) {
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirty = new WeakMap();
  const flagged = new WeakSet();

  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const syncField = (el) => {
    if (!el.matches?.('input, textarea')) return;
    const trimmedValid = el.value.trim().length >= (Number(el.getAttribute('minlength')) || 1);
    el.setCustomValidity(trimmedValid ? '' : el.dataset.emptyMsg || 'Please fill out this field.');

    let isInvalid;
    if (supportsUserInvalid) {
      isInvalid = el.matches(':user-invalid');
    } else {
      const state = dirty.get(el);
      isInvalid = Boolean(state?.submitted || state?.blurred) && !el.validity.valid;
      el.classList.toggle('user-invalid-fallback', isInvalid);
    }

    if (isInvalid) {
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
    }
  };

  form.querySelectorAll('input, textarea').forEach((el) => el.setAttribute('aria-invalid', 'false'));

  form.addEventListener(
    'blur',
    (e) => {
      const state = dirty.get(e.target) || {};
      state.blurred = true;
      dirty.set(e.target, state);
      syncField(e.target);
    },
    true
  );

  form.addEventListener('input', (e) => {
    if (e.target.hasAttribute('aria-invalid')) syncField(e.target);
  });

  form.addEventListener(
    'invalid',
    (e) => {
      const state = dirty.get(e.target) || {};
      state.submitted = true;
      dirty.set(e.target, state);
      syncField(e.target);
    },
    true
  );
}

// Page 3: Cart & Checkout (/cart.html)
async function initCartPage(cartSection) {
  const summaryEl = document.getElementById('order-summary');

  let products = [];
  try {
    products = await fetchProducts();
  } catch {
    cartSection.innerHTML = '<p class="muted">Could not load product catalog to verify cart.</p>';
    return;
  }

  const productMap = new Map(products.map((p) => [p.id, p]));

  function getResolvedCart() {
    const stored = loadCart();
    const valid = [];
    for (const entry of stored) {
      const product = productMap.get(entry.id);
      if (!product || product.stock < 1) continue;
      const qty = Math.max(1, Math.min(product.stock, Number(entry.qty) || 1));
      valid.push({ product, qty });
    }
    // Keep localStorage synced with valid items
    if (valid.length !== stored.length) {
      saveCart(valid.map(({ product, qty }) => ({ id: product.id, qty })));
    }
    return valid;
  }

  function renderCart() {
    const items = getResolvedCart();

    if (!items.length) {
      cartSection.innerHTML = `
        <div class="panel">
          <p class="muted">Your cart is currently empty.</p>
          <p class="summary-actions"><a href="/" class="btn">Browse catalog</a></p>
        </div>
      `;
      return;
    }

    const subtotal = items.reduce((sum, { product, qty }) => sum + product.price * qty, 0);

    const rowsHtml = items
      .map(({ product, qty }) => {
        const lineTotal = product.price * qty;
        return `
          <tr>
            <td>
              <a class="cart-item-title" href="/product.html?id=${encodeURIComponent(product.id)}">
                ${escapeHtml(product.name)}
              </a>
              <div class="stock-text">${formatINR(product.price)} each (${product.stock} in stock)</div>
            </td>
            <td>
              <div class="qty-controls">
                <button
                  type="button"
                  class="qty-btn"
                  data-action="dec"
                  data-id="${escapeHtml(product.id)}"
                  aria-label="Decrease quantity of ${escapeHtml(product.name)}"
                  ${qty <= 1 ? 'disabled' : ''}
                >-</button>
                <span class="qty-value">${qty}</span>
                <button
                  type="button"
                  class="qty-btn"
                  data-action="inc"
                  data-id="${escapeHtml(product.id)}"
                  aria-label="Increase quantity of ${escapeHtml(product.name)}"
                  ${qty >= product.stock ? 'disabled' : ''}
                >+</button>
              </div>
            </td>
            <td>${formatINR(lineTotal)}</td>
            <td>
              <button
                type="button"
                class="btn btn-secondary"
                data-action="remove"
                data-id="${escapeHtml(product.id)}"
                aria-label="Remove ${escapeHtml(product.name)} from cart"
              >Remove</button>
            </td>
          </tr>
        `;
      })
      .join('');

    cartSection.innerHTML = `
      <div class="cart-layout">
        <div class="panel">
          <h2>Items</h2>
          <table class="cart-table">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Qty</th>
                <th scope="col">Total</th>
                <th scope="col"><span class="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="cart-footer">
            <span>Subtotal</span>
            <strong>${formatINR(subtotal)}</strong>
          </div>
        </div>

        <div class="panel">
          <h2 id="checkout-heading">Checkout</h2>
          <form id="checkout-form" aria-labelledby="checkout-heading">
            <div class="field">
              <label for="buyer-name">Full name</label>
              <input
                id="buyer-name"
                name="name"
                type="text"
                autocomplete="name"
                minlength="2"
                required
                data-error="name-error"
                data-empty-msg="Please enter at least 2 characters for your name."
              >
              <div id="name-error" class="error-msg">Error: Enter your full name (at least 2 characters).</div>
            </div>

            <div class="field">
              <label for="buyer-address">Delivery address</label>
              <span id="address-hint" class="hint">Include street, city, and PIN code.</span>
              <textarea
                id="buyer-address"
                name="address"
                rows="3"
                autocomplete="street-address"
                minlength="5"
                required
                aria-describedby="address-hint"
                data-error="address-error"
                data-empty-msg="Please enter your delivery address (at least 5 characters)."
              ></textarea>
              <div id="address-error" class="error-msg">Error: Enter a complete delivery address (at least 5 characters).</div>
            </div>

            <button id="place-order-btn" type="submit" class="btn">
              Place Order (${formatINR(subtotal)})
            </button>
          </form>
        </div>
      </div>
    `;

    attachCheckoutHandler();
  }

  function attachCheckoutHandler() {
    const form = document.getElementById('checkout-form');
    if (!form) return;
    setupFormValidation(form);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      // Re-run trim checks before posting
      const nameInput = document.getElementById('buyer-name');
      const addrInput = document.getElementById('buyer-address');
      nameInput.setCustomValidity(nameInput.value.trim().length >= 2 ? '' : 'Enter at least 2 characters.');
      addrInput.setCustomValidity(addrInput.value.trim().length >= 5 ? '' : 'Enter at least 5 characters.');
      if (!form.reportValidity()) {
        const firstInvalid = form.querySelector(':invalid');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const submitBtn = document.getElementById('place-order-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Placing order...';

      const payload = {
        name: nameInput.value.trim(),
        address: addrInput.value.trim(),
        items: loadCart().map((item) => ({ id: item.id, qty: item.qty }))
      };

      try {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (!res.ok) {
          showStatus(data.error || 'Could not place order.', true);
          submitBtn.disabled = false;
          // Refresh catalog stock in case another order changed it
          products = await fetchProducts();
          productMap.clear();
          products.forEach((p) => productMap.set(p.id, p));
          renderCart();
          return;
        }

        // Order succeeded: clear cart, hide cart UI, render order summary
        saveCart([]);
        cartSection.hidden = true;
        showStatus(`Order ${data.order.id} placed successfully.`);
        renderOrderSummary(data.order);
      } catch {
        showStatus('Network error while placing order. Please try again.', true);
        submitBtn.disabled = false;
      }
    });
  }

  function renderOrderSummary(order) {
    if (!summaryEl) return;
    const rows = order.items
      .map(
        (item) => `
        <tr>
          <td>${escapeHtml(item.name)}</td>
          <td>${item.qty}</td>
          <td>${formatINR(item.price)}</td>
          <td>${formatINR(item.lineTotal)}</td>
        </tr>
      `
      )
      .join('');

    summaryEl.innerHTML = `
      <h2 id="order-summary-heading" tabindex="-1">Order Confirmed</h2>
      <div class="summary-meta">
        <div><strong>Order ID:</strong> ${escapeHtml(order.id)}</div>
        <div><strong>Date:</strong> ${new Date(order.createdAt).toLocaleString('en-IN')}</div>
        <div><strong>Buyer:</strong> ${escapeHtml(order.customer.name)}</div>
        <div><strong>Delivery address:</strong> ${escapeHtml(order.customer.address)}</div>
      </div>
      <table class="cart-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Qty</th>
            <th scope="col">Unit Price</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="cart-footer">
        <span>Total Paid</span>
        <strong>${formatINR(order.total)}</strong>
      </div>
      <div class="summary-actions">
        <a href="/" class="btn">Continue Shopping</a>
      </div>
    `;
    summaryEl.hidden = false;
    document.getElementById('order-summary-heading')?.focus();
  }

  cartSection.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    const cart = loadCart();
    const index = cart.findIndex((item) => item.id === id);
    if (index === -1) return;

    const product = productMap.get(id);
    if (action === 'remove') {
      cart.splice(index, 1);
      showStatus(`Removed "${product ? product.name : id}" from cart.`);
    } else if (action === 'inc' && product) {
      cart[index].qty = Math.min(product.stock, cart[index].qty + 1);
    } else if (action === 'dec') {
      cart[index].qty = Math.max(1, cart[index].qty - 1);
    }

    saveCart(cart);
    renderCart();
  });

  renderCart();
}

// Boot whichever page is active
document.addEventListener('DOMContentLoaded', () => {
  updateNavCount();

  const gridEl = document.getElementById('product-grid');
  if (gridEl) initCatalogPage(gridEl);

  const detailEl = document.getElementById('product-detail');
  if (detailEl) initProductPage(detailEl);

  const cartSection = document.getElementById('cart-section');
  if (cartSection) initCartPage(cartSection);
});
