'use strict';

// Shared synthetic data for the README screenshots and checkpoint recording.
// Nine input rows; A002 is an exact duplicate. The default rule retains eight.
module.exports.orderReview = {
  name: '十二月订单复盘',
  goal: '复盘十二月订单，核对重复记录并保留统计依据',
  inputs: [{id: 'orders', name: 'orders.csv', type: 'text/csv', content: [
    'order_id,channel,amount,status',
    'A001,Web,128,paid',
    'A002,App,246,paid',
    'A002,App,246,paid',
    'A003,Web,89,paid',
    'A004,App,168,paid',
    'A005,Store,359,paid',
    'A006,Web,128,paid',
    'A007,App,78,refunded',
    'A008,Store,199,paid'
  ].join('\n')}]
};
