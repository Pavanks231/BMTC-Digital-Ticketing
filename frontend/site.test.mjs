import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pageInfo, origin} from './src/site.mjs';
import {onRequest} from './functions/api/[[path]].js';
import {onRequest as middleware} from './functions/_middleware.js';

test('public sitemap, internal links and static images resolve',()=>{
  for(const [,url] of fs.readFileSync('public/sitemap.xml','utf8').matchAll(/<loc>(.*?)<\/loc>/g)){
    assert.equal(new URL(url).origin,origin);
    assert(pageInfo(new URL(url).pathname).found);
  }
  for(const path of fs.readdirSync('src',{recursive:true}).filter(path=>path.endsWith('.jsx'))){
    for(const [,url] of fs.readFileSync('src/'+path,'utf8').matchAll(/(?:to=|navigate\()["'](\/[^"']*)["']/g)){
      assert(pageInfo(url).found,url);
    }
  }
  for(const file of ['favicon.png','social.jpg','bmtc.webp']) assert(fs.statSync('public/'+file).size>0);
  for(const path of ['/missing','/admin/404','/passenger/no','/conductor/route/unknown']) assert(!pageInfo(path).found);
});
test('hosted HTTP requests redirect to HTTPS with the same path',async()=>{
  const response=await middleware({request:new Request(origin.replace('https:','http:')+'/privacy')});
  assert.equal(response.status,308);
  assert.equal(response.headers.get('location'),origin+'/privacy');
});
test('registration spam trap rejects automated form filling before email delivery',async()=>{
  const request=new Request(origin+'/api/auth/otp/registration/request',{method:'POST',headers:{origin},body:JSON.stringify({website:'spam'})});
  const response=await onRequest({request,env:{BMTC_EDGE_SECRET:'fixture'}});
  assert.equal(response.status,400);
});
