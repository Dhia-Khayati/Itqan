import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../src/server';
import { prisma } from '../src/lib/prisma';

let server: http.Server;
let baseUrl: string;

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

test('GET /api/health returns OK', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.service, 'ITQAN API');
  assert.equal(data.status, 'OK');
});

test('Admin subscription routes are registered and require authentication', async () => {
  const listRes = await fetch(`${baseUrl}/api/admin/subscriptions`);
  assert.equal(listRes.status, 401);

  const updateRes = await fetch(`${baseUrl}/api/admin/subscriptions/test-id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'ACTIVE' }),
  });
  assert.equal(updateRes.status, 401);
});

test('GET /api/categories returns 12 categories', async () => {
  const res = await fetch(`${baseUrl}/api/categories`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.categories.length, 12);
});

test('GET /api/professionals searches and computes Haversine distance', async () => {
  const res = await fetch(`${baseUrl}/api/professionals?categorySlug=plomberie&lat=36.8782&lng=10.3247`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.professionals.length >= 3);
  assert.equal(typeof data.professionals[0].distanceKm, 'number');
});

test('Client login, quote request, pro offer, accept quote -> booking flow', async () => {
  // 1. Client login
  const clientLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '+21655123456', password: 'Itqan2026!' }),
  });
  assert.equal(clientLogin.status, 200);
  const { token: clientToken } = await clientLogin.json();
  assert.ok(clientToken);

  // 2. Get categories
  const catRes = await fetch(`${baseUrl}/api/categories`);
  const { categories } = await catRes.json();
  const elec = categories.find((c: any) => c.slug === 'electricite');

  // 3. Client creates quote request
  const reqRes = await fetch(`${baseUrl}/api/quotes/requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientToken}` },
    body: JSON.stringify({
      categoryId: elec.id,
      title: 'Installation prise murale',
      description: 'Besoin d’installer deux prises dans le salon.',
      address: 'La Marsa, Tunis',
      city: 'Tunis',
      preferredDate: '2026-12-10',
    }),
  });
  assert.equal(reqRes.status, 201);
  const { quoteRequest } = await reqRes.json();

  // 4. Pro login (Karim M.)
  const proLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '+21622777888', password: 'Itqan2026!' }),
  });
  assert.equal(proLogin.status, 200);
  const { token: proToken } = await proLogin.json();

  // 5. Pro submits offer
  const offerRes = await fetch(`${baseUrl}/api/quotes/requests/${quoteRequest.id}/offers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${proToken}` },
    body: JSON.stringify({
      priceTnd: 80,
      estimatedDelay: 'Sous 2h',
      message: 'Disponible demain matin.',
    }),
  });
  assert.equal(offerRes.status, 201);
  const { quote } = await offerRes.json();

  // 6. Client accepts offer -> creates booking
  const acceptRes = await fetch(`${baseUrl}/api/quotes/offers/${quote.id}/accept`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clientToken}` },
  });
  assert.equal(acceptRes.status, 201);
  const { booking } = await acceptRes.json();
  assert.equal(booking.agreedPriceTnd, 80);
  assert.equal(booking.status, 'APPOINTMENT_CONFIRMED');
});
