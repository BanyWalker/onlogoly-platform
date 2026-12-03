"""Build the agreed company model and its repository documentation deterministically."""
from copy import deepcopy
import json
from pathlib import Path
import runpy

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parents[1]
ROOT = PLATFORM.parent
DOCS = ROOT / '公司本体建模'
PACKAGES = PLATFORM / 'ontology/model-packages/company'
H = runpy.run_path(str(HERE / 'import-company-model.py'))


def build():
    model = json.loads((PACKAGES / 'company-abstract.v0.6.json').read_text(encoding='utf-8'))
    objects = {o['id'].removeprefix('OBJ-CO-'): o for o in model['objects']}
    rename = {'组织机构': '公司', '持股安排': '股权持有', '控制安排': '控制关系',
              '商业往来安排': '商业往来', '财务快照': '财务数据', '证券交易安排': '证券挂牌'}

    def wording(value):
        if isinstance(value, str):
            for old, new in rename.items():
                value = value.replace(old, new)
            return value
        if isinstance(value, list):
            return [wording(v) for v in value]
        if isinstance(value, dict):
            return {k: wording(v) for k, v in value.items()}
        return value

    for code, obj in objects.items():
        obj.update(wording(obj))
        obj['attributes'] = [a for a in obj['attributes'] if a['dataType'] != 'Reference']
        obj['scope'] = '公司总体分析的抽象定义；公司、主体及事项按真实业务身份识别，不按研究视角复制。'
        obj['staticConstraints'] = []
        obj['boundary'] = {'includes': obj['definition'], 'excludes': ''}

    def attr(code, key):
        return next(a for a in objects[code]['attributes'] if a['id'] == f'ATTR-CO-{code}-{key}')

    def scalar(code, key, name, description, kind='String', required=False, values=None):
        a = {'id': f'ATTR-CO-{code}-{key}', 'name': name, 'dataType': kind,
             'required': required, 'nullable': False, 'cardinality': {'min': int(required), 'max': 1},
             'valueSemantics': description, 'termRefs': []}
        if values:
            a['allowedValues'] = [{'code': k, 'meaning': v, 'deprecated': False} for k, v in values]
        objects[code]['attributes'].append(a)

    common = ['recordCode', 'remarks', 'name', 'shortName', 'englishName', 'formerNames',
              'registrationScheme', 'registrationNumber', 'unifiedCreditCode', 'lei',
              'registeredJurisdiction', 'incorporationDate', 'registeredAddress', 'headquartersAddress', 'website']
    other = deepcopy(objects['ORG'])
    other.update(id='OBJ-CO-OTH', name='其他机构', domainId='DOMAIN-CO-D0',
                 definition='公司以外的组织主体，例如公共机构、监管机关、法院、事业单位及非营利组织。')
    other['attributes'] = [deepcopy(attr('ORG', key)) for key in common]
    for a in other['attributes']:
        a['id'] = a['id'].replace('ATTR-CO-ORG-', 'ATTR-CO-OTH-')
    other['identitySpec']['attributes'] = ['ATTR-CO-OTH-recordCode']
    other['source'] = ['公司本体建模/ontology-v0.7-review.md', 'company-abstract/v0.7']
    other['graph'] = {'x': 1720, 'y': 760}
    other['boundary'] = {'includes': other['definition'], 'excludes': '公司制银行、交易所及客户供应商公司仍使用公司类型；不得因业务角色重复建立其他机构。'}
    objects['OTH'] = other
    scalar('OTH', 'organizationKind', '机构类别', '组织性质，不表示股东、资金提供方或交易场所等业务角色。',
           'Enumeration', True, [('PUBLIC_BODY', '公共机构'), ('NONPROFIT', '非营利机构'), ('OTHER', '其他非公司组织')])
    objects['ORG']['attributes'] = [a for a in objects['ORG']['attributes'] if not a['id'].endswith('-organizationKind')]
    objects['ORG']['definition'] = '具有公司身份的经营主体，统一表示研究公司、关联公司及公司制银行等；股东、客户、供应商是其业务角色。'
    objects['ORG']['boundary']['excludes'] = '不包含非公司组织及无法独立识别为公司的工厂、门店、部门；同一公司不得因研究视角或参与角色重复建档。'
    definitions = {
        'OWN': ('股权持有', '明确一个持有人对一家被投公司的股权持有，以及权益类别、比例口径和业务期间。',
                '一般债券或其他非股权证券持仓不在本对象范围；对应证券只限定同一被投公司的股权类别，不另计一份持股。'),
        'CTL': ('控制关系', '明确一个或多个控制方对一家公司的控制，以及单独或共同控制模式、依据和有效期间。',
                '持股不自动推导控制；共同控制中的任一参与方不自动被认定为单独控制方。'),
        'APT': ('任职', '某人在某家公司担任一个职务及其任期。', '人员、公司、职务或任期不同应分别识别；不创建另一份人员身份。'),
        'BUS': ('业务板块', '一家公司按明确经营分析口径划分的业务组成。', '不是法人、部门或实际提供主体；不同公司的同名板块分别识别。'),
        'OFF': ('产品服务', '可识别的产品或服务，明确实际提供公司及相应业务板块分类。',
                '名称相同不等于产品身份相同；提供、制造、品牌所有与知识产权所有不互相推导。'),
        'COM': ('商业往来', '一家公司与一个明确交易对方在特定业务范围和期间内的商业往来。',
                '客户供应商是相对于本方公司的角色；融资协议、资本交易或法律事项不因相同参与方再复制为商业往来。'),
        'FIN': ('财务数据', '一家公司在一个期间、一套报表范围、准则和版本下的主要财务指标及报告信息。',
                '不是完整财务报表文件；合并与单体、原发与重述及不同期间不能混合或直接汇总。'),
        'TRD': ('证券挂牌', '一项证券在特定交易场所、市场代码、币种及适用期间下的上市或挂牌情况。',
                '不表示买卖成交；交易场所运营主体与场所名称分开，交易币种与证券面值币种分开。'),
        'TXN': ('资本交易', '具有独立标的、参与角色、条款及进展的发行、并购、处置、分红或回购等资本交易。',
                '同一交易不因研究公司或参与方视角不同复制；角色由具体角色关系绑定至参与方，不以全局对方角色字段代替。'),
        'LEG': ('法律合规事项', '可独立识别的诉讼仲裁、许可、监管处罚、担保、质押或重整事项。',
                '按事项类别使用申请方、相对方、处理机构、担保债权债务角色或质押角色，不把全部角色合并为涉及主体。'),
        'ESG': ('环境与社会事件', '可独立识别的环境、安全、产品或客户影响事件及其处置过程。',
                '同一次事件可以关联多家公司，不因公司视角复制；关联不自动认定法律责任，后续法律事项独立识别。'),
    }
    for code, (name, definition, boundary) in definitions.items():
        objects[code].update(name=name, definition=definition, boundary={'includes': definition, 'excludes': boundary})
    objects['SEC']['boundary']['excludes'] = '本版限定单一公司发行的证券工具；其他发行人及复杂衍生品需先扩展发行与权利结构。'
    objects['UNIT']['boundary']['excludes'] = '不把运营公司的法人身份再次创建为经营单元；运营不等于所有或控制。'
    objects['PRJ']['boundary']['excludes'] = '不合并并购交易、融资协议或法律案件；面向产品不等于已经研发成功或完成交付。'
    scalar('CTL', 'controlMode', '控制模式', '共同控制需按整体认定，不对每个参与方单独推导控制。',
           'Enumeration', True, [('SOLE', '单独控制'), ('JOINT', '共同控制')])
    scalar('TRD', 'venueName', '交易场所名称', '该挂牌所属实际市场或交易场所名称；另行引用其运营主体。', required=True)
    objects['TXN']['attributes'] = [a for a in objects['TXN']['attributes'] if a['id'] not in
                                  {'ATTR-CO-TXN-companyRole', 'ATTR-CO-TXN-counterpartyRole'}]
    attr('LEG', 'currentStage')['valueSemantics'] = '事项进展概览；具体阶段按事项类型解释，不强制许可、处罚、担保和诉讼共用一种流程。'
    for code in objects:
        for a in objects[code]['attributes']:
            if a['dataType'] == 'String' and ('日期' in a['name'] or a['name'] in {'期间开始', '期间结束', '任期开始', '任期结束', '签署日', '到期日'}):
                a['valueSemantics'] += ' 日期采用YYYY-MM-DD；日期格式和先后关系目前需要业务核对。'

    model['objects'] = list(objects.values())
    model['relations'] = []
    def rel(source, key, name, targets, reference, min_=0, max_='N', target_min=0, target_max='N', note=''):
        targets = targets.split(',')
        source_id = objects[source]['id']
        target_ids = [objects[t]['id'] for t in targets]
        rid = f'REL-CO-{source}-{key}'
        definition = f"{objects[source]['name']}—{name}→{' / '.join(objects[t]['name'] for t in targets)}。{note}"
        model['relations'].append({'id': rid, 'name': name, 'definition': definition,
            'sourceType': source_id, 'targetType': target_ids[0] if len(target_ids) == 1 else target_ids,
            'sourceCardinality': {'min': min_, 'max': max_}, 'targetCardinality': {'min': target_min, 'max': target_max},
            'compositionKind': 'Association', 'condition': note, 'direction': source_id + '→' + '|'.join(target_ids),
            'domainId': objects[source]['domainId'], 'crossDomainDeclared': any(objects[t]['domainId'] != objects[source]['domainId'] for t in targets),
            'annotation': {'label': name, 'showLabel': True}, 'termRefs': []})
        objects[source]['attributes'].append({'id': f'ATTR-CO-{source}-{key}', 'name': reference, 'dataType': 'Reference',
            'required': min_ > 0, 'nullable': False, 'cardinality': {'min': min_, 'max': max_},
            'referenceTarget': target_ids, 'relationRef': rid, 'termRefs': [], 'valueSemantics': definition})

    rel('ORG', 'businessLines', '包含', 'BUS', '业务板块', target_min=1, target_max=1,
        note='每个板块对应一家明确的分析口径公司；不把板块当作实际提供主体。')
    rel('ORG', 'offerings', '提供', 'OFF', '提供的产品服务', target_min=1,
        note='明确实际提供公司；同一产品可由多家公司提供，名称相同不自动合并。当前是否在供由生命周期状态说明。')
    rel('OFF', 'businessLines', '归属', 'BUS', '归属业务板块', note='通常一个板块，确有跨板块经营时允许多个，尚未分类可以为空。集团分类不自动推导母公司是实际提供方。')
    rel('ORG', 'operatingUnits', '运营', 'UNIT', '运营的经营单元', note='表示运营职责，不推导所有权；规划或关闭的单元可以暂未指定当前运营方。')
    rel('UNIT', 'businessLines', '支撑', 'BUS', '支撑的业务板块', note='明确经营资源支撑哪些业务；不推导具体产品的制造或交付责任。')
    rel('ORG', 'ledProjects', '牵头', 'PRJ', '牵头项目', target_min=1, note='允许共同牵头，其他参与者不自动视为牵头方。')
    rel('PRJ', 'offerings', '面向', 'OFF', '面向产品服务', note='表达研发或建设目标，不表示已产出或已交付。')
    rel('PER', 'appointments', '承担', 'APT', '任职', target_min=1, target_max=1, note='每项任职对应一名人员。')
    rel('APT', 'company', '任职于', 'ORG', '任职公司', 1, 1, note='一项任职明确一家公司、职务及任期。')
    rel('COM', 'offerings', '涉及', 'OFF', '涉及产品服务', note='明确该项往来的产品范围，不表示该公司提供其全部涉及产品。')
    rel('FIN', 'company', '归属', 'ORG', '财务归属公司', 1, 1, note='明确报告主体；合并口径不等于每个成员公司的单体财务。')
    rel('ORG', 'issuedSecurities', '发行', 'SEC', '发行证券', target_min=1, target_max=1, note='本版每项证券对应一个发行公司；不从交易代码推断公司身份。')
    rel('TRD', 'security', '对应', 'SEC', '挂牌证券', 1, 1, note='一项挂牌对应一项证券，不表示证券成交。')
    rel('TRD', 'venueOperator', '挂牌于', 'ORG,OTH', '交易场所运营主体', 1, 1, note='目标是交易场所运营主体；实际场所由交易场所名称字段确定，不能连接任意机构。')
    rel('AGR', 'securities', '约定', 'SEC', '涉及证券', note='仅对协议实际约定的证券建立关系，不从融资公司自动推断。')
    rel('ESG', 'company', '涉及', 'ORG', '涉及公司', 1, note='同一次事件可涉及多家公司，关联不自动认定责任。')
    rel('ESG', 'units', '涉及', 'UNIT', '涉及经营单元', note='明确受影响或发生事件的设施范围。')
    rel('ESG', 'offerings', '涉及', 'OFF', '涉及产品服务', note='明确召回或其他产品服务影响范围。')
    rel('ESG', 'legalMatters', '关联', 'LEG', '关联法律事项', note='同一事件与后续处罚等独立事项分别识别，不自动推导因果或责任。')
    rel('OWN', 'holder', '关联持有人', 'ORG,PER,OTH', '持有人', 1, 1, note='一个持有人；机构和自然人使用统一主体身份。')
    rel('OWN', 'company', '指向被投公司', 'ORG', '被投公司', 1, 1, note='一家被投公司；与持有人关系不能合并，两者都可能是公司。')
    rel('OWN', 'equitySecurity', '对应', 'SEC', '对应股权证券', 0, 1, note='可选地限定同一被投公司发行的股权类证券；不重复计算公司与证券两个口径。')
    rel('CTL', 'controllers', '关联控制方', 'ORG,PER,OTH', '控制方', 1, note='控制模式为单独时仅一个控制方；共同控制时按共同认定的整体表达。')
    rel('CTL', 'controlledCompany', '作用于', 'ORG', '被控制公司', 1, 1, note='明确一家被控制公司；控制方与被控制方不得相同。')
    rel('COM', 'company', '关联本方', 'ORG', '本方公司', 1, 1, note='客户或供应商角色以本方公司为参照。')
    rel('COM', 'counterparty', '关联对方', 'ORG,OTH', '交易对方', 1, 1, note='双边往来对应一个不同于本方的交易对方；不同业务范围、角色或期间可分别识别。')
    rel('AGR', 'borrowers', '约定融资方', 'ORG', '融资方', 1, note='区分融资方与资金提供方，允许共同融资。')
    rel('AGR', 'funders', '约定资金方', 'ORG,PER,OTH', '资金提供方', 1, note='允许多方提供资金；不同逐方额度、利率和期限不使用平行数组，复杂逐方条款需扩展。')
    for key, name, ref, target, note in [
        ('acquirers', '关联取得方', '取得方', 'ORG,PER,OTH', '并购、购买或回购中的取得方。'),
        ('sellers', '关联出让方', '出让方', 'ORG,PER,OTH', '并购、出售或回购中的出让方。'),
        ('issuers', '关联发行方', '发行方', 'ORG', '证券发行、转股、赎回或激励中的发行公司。'),
        ('subscribers', '关联认购方', '认购方', 'ORG,PER,OTH', '发行中的认购方，不把交易标的当作认购方。'),
        ('distributors', '关联分配方', '分配方', 'ORG', '分红等分配交易中的公司。'),
        ('recipients', '关联受领方', '受领方', 'ORG,PER,OTH', '分红、股权激励、转股或赎回中适用的受领主体。'),
        ('targets', '指向标的', '交易标的', 'ORG,SEC,UNIT', '标的与交易参与主体分开；按交易类型使用。'),
        ('agreements', '依据', '融资协议', 'AGR', '只关联实际作为交易依据的融资协议；协议额度不等同实际交易金额。'),
    ]:
        rel('TXN', key, name, target, ref, note=note)
    for key, name, ref, target, note in [
        ('applicants', '关联申请方', '申请方', 'ORG,PER,OTH', '诉讼原告、仲裁申请人、许可或重整申请方；仅在适用类型使用。'),
        ('respondents', '关联相对方', '相对方', 'ORG,PER,OTH', '诉讼或仲裁相对方，监管处置和处罚的对象；许可不强制存在相对方。'),
        ('authorities', '关联处理机构', '处理机构', 'ORG,OTH', '实际处理该事项的法院、监管或许可机构，不推导为案件当事方。'),
        ('guarantors', '关联担保方', '担保方', 'ORG,PER,OTH', '担保事项适用，不能混同债务人。'),
        ('debtors', '关联债务方', '债务方', 'ORG,PER,OTH', '担保或质押事项对应的债务主体。'),
        ('creditors', '关联债权方', '债权方', 'ORG,PER,OTH', '担保事项适用，明确被保障的债权主体。'),
        ('pledgors', '关联出质方', '出质方', 'ORG,PER,OTH', '质押事项适用，不自动等于债务方。'),
        ('pledgees', '关联质权方', '质权方', 'ORG,PER,OTH', '质押事项适用，区别于出质方。'),
        ('collateral', '指向标的', '担保质押标的', 'ORG,SEC,UNIT', '可引用已建模的股权所属公司、证券或经营资源；金额、财产权利与法律适用性另核对。'),
    ]:
        rel('LEG', key, name, target, ref, note=note)

    # Existing terminology IDs and codes are reused; only stale descriptions change.
    domain_notes = {
        'D0': '人员和非公司组织的统一身份；公司制主体使用公司，不因业务角色复制。',
        'D1': '公司身份与概况；研究公司、关联公司及公司制银行等使用同一公司类型。',
        'D2': '股权持有、控制关系及任职；通过必要角色关系明确参与主体。',
        'D3': '公司业务板块与产品服务；公司提供产品服务，产品服务归属板块。',
        'D4': '经营单元、项目及商业往来；运营、项目目标和往来范围分别表达。',
        'D5': '按公司、期间、报表范围、准则和版本区分的主要财务数据。',
        'D6': '证券、证券挂牌、融资协议和资本交易；工具、挂牌、合同及交易分别识别。',
        'D7': '法律合规事项；按事项类别区分程序、处理、担保和质押角色。',
        'D8': '可涉及多家公司的环境与社会事件及其影响，后续法律事项另行关联。',
        'D9': '行业分类及政策环境暂由相关属性承载，需要层级分析时再扩展。',
    }
    for d in model['domains']:
        d['description'] = domain_notes[d['domainId'].split('-')[-1]]
    model['meta'] = {'version': 'v0.7', 'generator': 'company-business-model/1.0', 'status': 'draft',
                     'forwardOnly': True, 'singleRelationPerObjectPair': False,
                     'sourceDocument': '公司本体建模/ontology-v0.7-review.md',
                     'counts': H['counts'](model)}
    return model


def document(model):
    names = {o['id']: o['name'] for o in model['objects']}
    card = lambda c: f"{c['min']}..{c['max']}"
    doc = ['# 公司本体业务模型 v0.7', '', '日期：2026-12-03。业务范围：公司总体分析。用户已同意开始落地；定义保持草稿，不创建公司事实、规则或运行实例。', '',
           '公司是明确的主体类型。对象名称使用业务概念，不统一添加安排或记录。主体的参与角色、产品分类和经营责任分别定义；同一对类型仅在角色或业务含义确实不同时保留多条关系。', '',
           '## 公司 产品服务与业务板块', '',
           '公司—提供→产品服务；公司—包含→业务板块；产品服务—归属→业务板块。三者分别表示实际提供主体、公司业务划分和产品分类，不能互相替代。集团板块包含子公司产品时，不自动推导母公司是提供方。', '',
           '每个板块对应一个公司分析口径；不同公司同名板块分别识别。产品可以有多个实际提供公司；通常归一个板块，确有跨板块经营才关联多个，未分类可以为空。同名产品不自动合并。公司运营经营单元，经营单元支撑业务板块，项目面向产品服务；不自动推导生产、品牌或知识产权责任。', '',
           '## 对象与边界', '', '| 编码 | 对象 | 定义 | 边界 |', '| --- | --- | --- | --- |']
    for o in model['objects']:
        doc.append(f"| {o['id']} | {o['name']} | {o['definition']} | {o['boundary']['excludes']} |")
    doc += ['', '## 关系完整清单', '', '基数第一列表示一个源实例对应多少目标；第二列表示一个目标对应多少源实例。联合目标基数是该角色所有允许类型的合计，不是每种目标都必填。角色列表中的可选关系按事项类型进一步约束。', '',
            '| 源对象 | 正向关系 | 目标对象 | 源对应目标数 | 目标对应源数 | 业务含义 |', '| --- | --- | --- | --- | --- | --- |']
    for r in model['relations']:
        targets = r['targetType'] if isinstance(r['targetType'], list) else [r['targetType']]
        doc.append('| ' + ' | '.join([names[r['sourceType']], r['name'], ' / '.join(names[t] for t in targets),
                                    card(r['sourceCardinality']), card(r['targetCardinality']), r['condition']]) + ' |')
    doc += ['', '## 身份 期间与业务核对', '',
            '稳定业务编码保留为平台身份键，避免名称或状态变化改变身份；它不自动保证真实业务去重。公司及其他机构按登记体系、辖区和登记标识核对；人员不能仅凭姓名合并。股权持有按持有人、被投公司、权益类别、直接或间接口径、业务日期核对；任职按人员、公司、职务和任期核对。财务数据按公司、期间、范围、准则、版本及币种口径核对；挂牌按证券、场所、代码、币种及适用期间核对。事项按业务编号、主体角色、标的及业务日期核对，不按研究公司视角复制。', '',
            '持股比例须为0至100，存在比例时说明分母口径及计量日；日期使用YYYY-MM-DD，开始不得晚于结束；单独控制仅一个控制方，共同控制至少两个；控制方不得与被控制公司相同。商业往来双方不得相同。对应股权证券须由被投公司发行并属于股权工具。', '',
            '资本交易：并购、处置、回购核对取得方、出让方和标的；发行核对发行方与发行证券，已完成且认购人已知时明确认购方；分红核对分配方，已明确受领对象时补充受领方；激励、转股和赎回按其适用阶段核对发行方、受领方及证券。未知参与方不得用虚构主体凑基数。各角色关系只对适用交易类型使用。', '',
            '法律合规：诉讼仲裁核对申请方、相对方及处理机构；许可核对申请方和许可机关；监管处罚核对处置对象和处理机关；担保核对担保方、债务方和债权方；质押核对出质方、质权方、债务方及标的；重整按实际程序核对。具体责任、逐方金额、期限及复杂标的权利结构尚不由通用关系完整覆盖。', '',
            '平台已自动执行数据类型、枚举、必填、业务编码唯一及关系端点和基数校验。上述跨字段、跨关系、业务去重与按类型条件约束在本版作为明确业务核对要求，没有伪装成已启用的自动规则；规则引擎扩展属于后续实现。', '',
            '## 落地与验证', '',
            '通过带修订号的API更新已有对象，保留已有对象内部键；新增其他机构。先备份权威模型提交链和术语目录，确认当前没有业务实例，解绑旧概括引用后删除被替代关系，再创建角色关系并完整绑定引用属性。领域复用术语目录稳定ID，只更新本次过时的领域说明；不修改术语、词表和其他模块。', '',
            '迁移先在当前工作空间副本演练，再应用活动工作空间；导入不是整包原子事务，失败日志、迁移前快照及逐请求审计用于诊断恢复。保存公司居中的业务布局，并通过API、权威提交链、浏览器及模型语义测试核对。', '']
    path = DOCS / 'ontology-v0.7-review.md'
    path.write_text('\n'.join(doc), encoding='utf-8')
    model['meta']['sourceSha256'] = H['sha'](path.read_bytes())
    fields = ['# 公司本体 v0.7 完整字段目录', '', f"{model['meta']['counts']['objects']}类对象，{model['meta']['counts']['attributes']}项属性，{len(model['relations'])}项引用属性与正向关系一一对应。", '']
    for d in model['domains']:
        fields += ['## ' + d['name'], '']
        for o in model['objects']:
            if o['domainId'] != d['domainId']:
                continue
            fields += ['### ' + o['name'], '', o['definition'], '', '| 属性 | 类型 | 基数 | 说明 |', '| --- | --- | --- | --- |']
            for a in o['attributes']:
                description = a['valueSemantics']
                if a.get('allowedValues'):
                    description += '；枚举：' + '、'.join(v['code'] + '=' + v['meaning'] for v in a['allowedValues'])
                if a.get('referenceTarget'):
                    description += '；目标：' + ' / '.join(names[t] for t in a['referenceTarget'])
                fields.append('| ' + ' | '.join([a['name'], a['dataType'], card(a['cardinality']), description.replace('|', ' / ')]) + ' |')
            fields.append('')
    (DOCS / 'ontology-v0.7-field-catalog.md').write_text('\n'.join(fields), encoding='utf-8')


if __name__ == '__main__':
    result = build()
    document(result)
    H['validate'](result)
    H['save'](PACKAGES / 'company-abstract.v0.7.json', result)
    print(json.dumps(result['meta']['counts']))
