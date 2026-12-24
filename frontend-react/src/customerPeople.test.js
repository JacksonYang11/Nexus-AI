import test from 'node:test'
import assert from 'node:assert/strict'
import {filterPeople,staffFor,contractFor} from './customerPeople.js'

const data={employees:[{code:'T-001',name:'员工甲',job:'前台',gender:'F'},{code:'T-002',name:'员工乙',job:'主管'}]}
test('只有名册也能搜索员工，缺少性别和基本工资时不推测',()=>{
  const rows=staffFor({data})
  assert.equal(rows[0].gender,'女')
  assert.equal(rows[1].gender,'')
  for(const q of ['t-002','乙','主管'])assert.deepEqual(filterPeople(rows,q),[rows[1]])
  assert.equal(contractFor({name:'示例'},rows[1]).salary,null)
})
test('按工号关联档案，合同取基本工资，保留零值',()=>{
  const [p]=staffFor({data,result:{rows:[{code:'T-002',parts:{base:0},gross:150}]}})
  const contract=contractFor({name:'示例'},p)
  assert.equal(contract.workerName,'员工乙')
  assert.equal(contract.salary,0)
  assert.equal(contract.sample,true)
})
