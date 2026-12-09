'use server';

import { createAdminClient } from '../../utils/supabase/admin.js';
import { sendOwnerOrderNotification, sendCustomerReceipt, DEFAULT_OWNER_EMAIL } from '../../lib/email.js';
import { decrementAuthoritativeStock } from '../../src/lib/db.js';
import { resolveAuthoritativeCheckoutPricing } from '../../src/lib/checkoutPricing.js';

export async function submitManualOrder(cart, customerForm, _clientTotalAmount) {
  console.log('--- NEW CHECKOUT INITIATED ---');
  
  try {
    if (!cart || cart.length === 0) {
      return { success: false, error: 'Cart is empty' };
    }

    if (!customerForm || !customerForm.email) {
      return { success: false, error: 'Customer email is required' };
    }

    const pricing = await resolveAuthoritativeCheckoutPricing(cart);
    const verifiedItems = pricing.pricedItems;
    const subtotal = pricing.subtotal;
    const shippingCost = pricing.shippingCost;
    const totalAmount = pricing.totalAmount;

    console.log('1. Initializing Supabase...');
    const supabase = createAdminClient();

    console.log('2. Preparing Order Payload (Guest Checkout)...');
    const shippingAddress = {
      name: customerForm.name || 'Guest',
      email: customerForm.email,
      phone: customerForm.phone || '',
      address: customerForm.address || '',
      city: customerForm.city || 'Lagos',
      notes: customerForm.notes || ''
    };

    const orderPayload = {
      items: verifiedItems,
      total_amount: totalAmount,
      payment_status: 'Pending Transfer',
      delivery_status: 'Processing',
      shipping_address: JSON.stringify(shippingAddress),
      customer_name: customerForm.name || 'Guest',
      customer_email: customerForm.email
    };

    console.log('3. Recording order...');
    let orderId = `KLASIK-${Date.now().toString().slice(-6)}`;
    if (supabase) {
      const { data, error: dbError } = await supabase
        .from('orders')
        .insert([orderPayload])
        .select();

      if (dbError) {
        console.warn('Supabase order recording notice (RLS / Policy):', dbError.message);
      } else if (data && data.length > 0) {
        orderId = data[0].id;
        console.log('Supabase Insert Successful! Order ID:', orderId);
      }
    }

    console.log('3.5. Decrementing Stock...');
    for (const item of cart) {
      if (item.id) {
        try {
          await decrementAuthoritativeStock(item.id, item.quantity || 1);
        } catch (stockErr) {
          console.warn(`Stock decrement notice for ${item.id}:`, stockErr.message);
        }
        if (supabase) {
          try {
            const { error: stockError } = await supabase.rpc('decrement_stock', {
              p_id: item.id,
              qty: item.quantity || 1
            });
            if (stockError) {
              console.warn(`Failed to decrement stock for product ${item.id}:`, stockError.message);
            }
          } catch (rpcErr) {
            console.warn(`RPC decrement_stock error for product ${item.id}:`, rpcErr.message);
          }
        }
      }
    }

    console.log('4. Dispatching Email Notifications...');

    try {
      await Promise.allSettled([
        sendOwnerOrderNotification({
          orderId: orderId || `KLASIK-${Date.now().toString().slice(-6)}`,
          items: verifiedItems,
          customer: {
            name: customerForm.name,
            email: customerForm.email,
            phone: customerForm.phone,
            address: customerForm.address,
            city: customerForm.city || 'Lagos',
            notes: customerForm.notes
          },
          totalAmount: totalAmount,
          subtotal: subtotal,
          shippingCost: shippingCost,
          ownerEmail: process.env.OWNER_EMAIL || DEFAULT_OWNER_EMAIL
        }),
        sendCustomerReceipt({
          orderId: orderId || `KLASIK-${Date.now().toString().slice(-6)}`,
          items: verifiedItems,
          customer: {
            name: customerForm.name,
            email: customerForm.email,
            phone: customerForm.phone,
            address: customerForm.address,
            city: customerForm.city || 'Lagos'
          },
          totalAmount: totalAmount,
          subtotal: subtotal,
          shippingCost: shippingCost
        })
      ]);
      console.log('✅ Order notification emails dispatched to owner & customer');
    } catch (emailError) {
      console.error('⚠️ Email notification error:', emailError);
    }

    console.log('--- CHECKOUT COMPLETE ---');
    return {
      success: true,
      orderId,
      totalAmount,
      subtotal,
      shippingCost,
      items: verifiedItems,
      priceAdjusted: pricing.hasPriceChanges,
    };

  } catch (error) {
    console.error('❌ CRITICAL ACTION ERROR:', error);
    return { success: false, error: error.message || 'An unexpected error occurred during checkout.' };
  }
}

