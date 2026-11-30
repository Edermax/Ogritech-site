/* OGRITECH — ADMINISTRAÇÃO DA PLATAFORMA */
const SEGMENTS = {
    ...Object.fromEntries(OgritechCatalogProfiles.segments.map(entry => [entry.code, {icon:"●",color:entry.profile === "food" ? "#087f8c" : entry.profile === "crafts" ? "#996d45" : "#4775a2"}])),
    "Barbearia": { icon: "✂", color: "#f0d477" }, "Salão de beleza": { icon: "✦", color: "#d173df" },
    "Manicure": { icon: "◇", color: "#f18fb4" }, "Bronzeamento": { icon: "☀", color: "#f0ad4e" },
    "Professor de música": { icon: "♫", color: "#6ba8f7" }, "Personal training": { icon: "◆", color: "#65d39b" },
    "Lanchonete": { icon: "☷", color: "#65d39b" }, "Restaurante": { icon: "☷", color: "#f0d477" },
    "Confeitaria": { icon: "☷", color: "#d173df" }, "Pizzaria": { icon: "☷", color: "#f0ad4e" },
    "Outro": { icon: "●", color: "#8fa3aa" }
};
let businesses = [], businessMenus = [], plans = [], products = [], subscriptions = [], users = [], invoices = [], billingCustomers = [], payments = [], refunds = [], selectedBusinessId = null;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyPrecise = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const $ = (id) => document.getElementById(id);
const segmentKey=value=>OgritechCatalogProfiles.segment(value)?.code || value;
const adminIcon = (name) => `<svg class="admin-icon" width="18" height="18" aria-hidden="true" focusable="false"><use href="assets/owner-icons.svg#${name}"></use></svg>`;
const environmentUrl = (path) => window.ogritechEnvironmentUrl?.(path) || path;
const escapeHtml = (value = "") => String(value).replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]));

async function checkPlatformAdminWithRetry() {
    const delays = [0, 300, 900];
    let lastError = null;
    for (const delay of delays) {
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        const result = await supabaseClient.rpc("is_platform_admin");
        if (!result.error) return result;
        lastError = result.error;
    }
    return { data: false, error: lastError };
}

async function validatePlatformAdmin() {
    sessionStorage.removeItem("ogritechMasterMode"); sessionStorage.removeItem("ogritechMasterBusinessId"); sessionStorage.removeItem("ogritechMasterBusinessName");
    const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) {
        console.error("Falha ao validar sessão administrativa:", sessionError);
        $("adminLoading").textContent = "Não foi possível validar sua sessão. Atualize a página para tentar novamente.";
        return false;
    }
    if (!session) { window.location.replace(environmentUrl("login/")); return false; }
    const { data: isAdmin, error } = await checkPlatformAdminWithRetry();
    if (error) {
        console.error("Falha ao validar privilégio administrativo:", error);
        $("adminLoading").textContent = "Não foi possível validar seu acesso administrativo. Atualize a página para tentar novamente.";
        return false;
    }
    if (!isAdmin) {
        await supabaseClient.auth.signOut();
        sessionStorage.clear();
        window.location.replace(environmentUrl("login/"));
        return false;
    }
    const { data: profile } = await supabaseClient.from("profiles").select("full_name, active").eq("id", session.user.id).single();
    if (!profile?.active) { await supabaseClient.auth.signOut(); window.location.replace(environmentUrl("login/")); return false; }
    $("platformOwnerName").textContent = profile.full_name;
    return true;
}

async function loadData() {
    const [businessResult, planResult, productResult, subscriptionResult, userResult, customerResult, invoiceResult, paymentResult, refundResult] = await Promise.all([
        supabaseClient.from("saas_clients").select("id,barbershop_id,name,segment,contact_name,owner_email,phone,plan,monthly_fee,origin,notes,status,invite_status,user_count,client_count,appointment_count,business_revenue,created_at").is("deleted_at", null).order("created_at", { ascending: true }).limit(500),
        supabaseClient.from("saas_plans").select("id,product_id,code,name,menu_offer_code,monthly_fee,annual_fee,active,description,features,featured,display_order,max_users,max_professionals,max_services").order("display_order"),
        supabaseClient.from("platform_products").select("id,code,name,launch_state,display_order").eq("active",true).order("display_order"),
        supabaseClient.from("platform_subscriptions").select("id,billing_customer_id,product_id,plan_id,status,base_amount,current_period_end,tester_kind,tester_note").order("created_at",{ascending:false}).limit(2000),
        supabaseClient.functions.invoke("platform-users", { body: { action: "list" } }),
        supabaseClient.from("billing_customers").select("id,saas_client_id,billing_email,payment_method,billing_day").limit(1000),
        supabaseClient.from("platform_invoices").select("id,invoice_number,billing_customer_id,status,issue_date,due_date,subtotal,discount_total,credit_total,total,paid_total,refunded_total,notes,is_monthly_waived,created_at").order("created_at", { ascending: false }).limit(1000),
        supabaseClient.from("platform_payments").select("id,invoice_id,method,status,gross_amount,fee_amount,paid_at,created_at").order("created_at", { ascending: false }).limit(2000),
        supabaseClient.from("platform_refunds").select("id,payment_id,refund_type,status,amount,reason,created_at").limit(2000)
    ]);
    if (businessResult.error) throw businessResult.error;
    if (planResult.error) throw planResult.error;
    if (productResult.error) throw productResult.error;
    if (subscriptionResult.error) throw subscriptionResult.error;
    if (userResult.error || userResult.data?.error) throw userResult.error || new Error(userResult.data.error);
    const authUsersWithoutProfile = userResult.data?.auth_users_without_profile || [];
    if (authUsersWithoutProfile.length) {
        throw new Error(`${authUsersWithoutProfile.length} usuário(s) do Auth estão sem perfil. Não use convites diretos pelo painel Supabase; corrija o provisionamento antes de continuar.`);
    }
    if (customerResult.error) throw customerResult.error;
    if (invoiceResult.error) throw invoiceResult.error;
    if (paymentResult.error) throw paymentResult.error;
    if (refundResult.error) throw refundResult.error;
    businesses = businessResult.data || [];
    const businessIds = businesses.map((business) => business.barbershop_id).filter(Boolean);
    businessMenus = [];
    if (businessIds.length) {
        const { data, error } = await supabaseClient.from("online_menus").select("barbershop_id,slug").in("barbershop_id", businessIds);
        if (error) throw error;
        businessMenus = data || [];
    }
    products = (productResult.data || []).filter((product) => product.code === "menu");
    plans = (planResult.data || []).filter((plan) => products.some((product) => product.id === plan.product_id));

    subscriptions = subscriptionResult.data || [];
    users = (userResult.data?.users || []).filter((profile) => profile.id !== sessionStorage.getItem("japaUserId"));
    billingCustomers = customerResult.data || [];
    invoices = invoiceResult.data || [];
    payments = paymentResult.data || [];
    refunds = refundResult.data || [];
}

function isMenuBusiness(business) {
    const customer = billingCustomers.find((item) => item.saas_client_id === business.id);
    return subscriptions.some((item) => item.billing_customer_id === customer?.id && products.some((product) => product.id === item.product_id));
}
function canOperateMenu(business) {
    return business?.status === "Ativo" && products.some((product) => {
        const subscription = subscriptionFor(business, product);
        return subscription && ["active", "trial", "grace_period"].includes(subscription.status) && (!subscription.current_period_end || new Date(subscription.current_period_end) > new Date());
    });
}
function renderSummary() {
    const menuBusinesses = businesses.filter(isMenuBusiness);
    const active = menuBusinesses.filter(canOperateMenu);
    $("businessCount").textContent = menuBusinesses.length;
    $("segmentCount").textContent = new Set(menuBusinesses.map((business) => segmentKey(business.segment))).size;
    $("activeCount").textContent = active.length;
    const realBusinesses = active.filter((business) => business.origin === "Cliente real");
    $("monthlyRevenue").textContent = money.format(realBusinesses.reduce((sum, business) => sum + Number(business.monthly_fee), 0));
}

function renderSegments() {
    const menuBusinesses = businesses.filter(isMenuBusiness);
    $("segmentSummary").textContent = `${menuBusinesses.length} negócio(s) com catálogo · ${businesses.length - menuBusinesses.length} cadastro(s) no histórico`;
    $("segmentGrid").innerHTML = [...new Set(menuBusinesses.map((business) => segmentKey(business.segment)))].map((segment) => {
        const meta = SEGMENTS[segment] || SEGMENTS.Outro;
        const count = menuBusinesses.filter((business) => segmentKey(business.segment) === segmentKey(segment)).length;
        return `<article class="segment-card" style="--segment-color:${meta.color}"><i>${adminIcon("store")}</i><div><strong>${escapeHtml(OgritechCatalogProfiles.label(segment))}</strong><span>${count} negócio${count === 1 ? "" : "s"}</span></div><b>${count}</b></article>`;
    }).join("") || '<p class="admin-muted">Os segmentos aparecerão quando o primeiro negócio tiver uma assinatura de catálogo.</p>';
}

function renderBusinesses() {
    const query = $("businessSearch").value.trim().toLocaleLowerCase("pt-BR"), segment = $("segmentFilter").value;
    const scope = $("businessScope").value;
    const filtered = businesses.filter((business) => (scope === "all" || (scope === "menu" ? isMenuBusiness(business) : !isMenuBusiness(business))) && `${business.name} ${business.contact_name} ${business.owner_email || ""} ${OgritechCatalogProfiles.label(business.segment)}`.toLocaleLowerCase("pt-BR").includes(query) && (segment === "all" || segmentKey(business.segment) === segmentKey(segment)));
    $("businessTableBody").innerHTML = filtered.map((business) => {
        const meta = SEGMENTS[business.segment] || SEGMENTS.Outro;
        return `<tr><td><button class="business-link" data-action="detail" data-id="${business.id}"><span class="business-symbol" style="--segment-color:${meta.color}">${adminIcon("store")}</span><strong>${escapeHtml(business.name)}</strong></button></td>
        <td>${escapeHtml(OgritechCatalogProfiles.label(business.segment))}</td><td>${escapeHtml(business.contact_name)}</td><td><strong>${escapeHtml(business.phone || "Telefone pendente")}</strong><br><small>${escapeHtml(business.owner_email || "E-mail pendente")}</small></td><td><span class="origin-badge">${escapeHtml(business.origin)}</span></td>
        <td><span class="plan-badge">${escapeHtml(isMenuBusiness(business) ? business.plan : "Histórico · " + business.plan)}</span>${products.map(product => subscriptionFor(business,product)).find(subscription => subscription?.tester_kind) ? '<br><small>Isenção administrativa</small>' : ''}</td><td>${money.format(business.monthly_fee)}</td><td><span class="${business.status === "Ativo" ? "active-badge" : "suspended-badge"}">${escapeHtml(business.status)}</span></td>
        <td><div class="admin-row-actions"><button data-action="operate" data-id="${business.id}" ${canOperateMenu(business) ? "" : 'disabled title="A operação exige uma assinatura de catálogo com acesso ativo"'}>${adminIcon("arrow")}Abrir painel</button><button data-action="open-menu" data-id="${business.id}" title="Visualizar cardápio público em uma nova aba">${adminIcon("book")}Abrir cardápio</button><button data-action="edit" data-id="${business.id}">${adminIcon("edit")}Editar</button><button class="danger" data-action="delete" data-id="${business.id}">${adminIcon("archive")}Arquivar</button></div></td></tr>`;
    }).join("");
    $("businessEmpty").classList.toggle("hidden", filtered.length > 0);
    document.querySelector(".business-table-wrap").classList.toggle("hidden", filtered.length === 0);
}

function renderPlans() {
    $("plansGrid").innerHTML = plans.map((plan) => {
        const offer = OgritechOffers.forPlan(plan), active = plan.active !== false;
        const features = Array.isArray(plan.features) ? plan.features : [];
        const limit = plan.max_users == null ? "Ilimitado" : Number(plan.max_users).toLocaleString("pt-BR");
        const link = environmentUrl(`criar-cardapio/${offer.code}/?plano_id=${encodeURIComponent(plan.id)}`);
        return `<article class="plan-card ${plan.featured ? "featured" : ""}">${plan.featured ? '<span class="recommended-plan">RECOMENDADO</span>' : ""}<p class="platform-kicker">${escapeHtml(plan.name)}</p><strong>${money.format(plan.monthly_fee)}<small>/mês</small></strong><p>Ou ${OgritechOffers.format(offer.annualCents)}/ano · teste único de 14 dias</p><p>${escapeHtml(plan.description)}</p><p><span class="${active ? 'active-badge' : 'suspended-badge'}">${active ? 'Disponível para contratação' : 'Indisponível para novas contratações'}</span></p><p>Base: ${offer.orders ? 'Completo · pedidos e vendas no painel' : 'Essencial · atendimento no WhatsApp'}</p><div class="plan-limits"><span>${limit} usuários</span></div><ul>${features.map(feature => `<li>✓ ${escapeHtml(feature)}</li>`).join("")}</ul><button type="button" class="outline-cyan-button full" data-edit-plan="${plan.id}">Editar plano</button>${active ? `<a class="outline-cyan-button full" href="${escapeHtml(link)}" target="_blank" rel="noopener">Abrir contratação deste plano</a>` : ""}</article>`;
    }).join("") || '<p>Nenhum plano cadastrado. Use Criar novo plano para começar.</p>';
}

function optionalPositiveInteger(value) {
    if (String(value).trim() === "") return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : NaN;
}

function openPlanForm(plan = null) {
    $("planForm").reset(); $("planFormMessage").textContent = "";
    $("planId").value = plan?.id || ""; $("planName").value = plan?.name || "";
    $("planName").readOnly = Boolean(plan);
    $("planCode").value = plan?.code || ""; $("planCode").readOnly = Boolean(plan); $("planCode").dataset.edited = "false";
    $("planOffer").value = plan ? OgritechOffers.forPlan(plan).code : "encomendas"; $("planOffer").disabled = Boolean(plan);
    $("planPrice").value = plan ? Number(plan.monthly_fee).toFixed(2) : "";
    $("planAnnualPrice").value = plan ? (OgritechOffers.forPlan(plan).annualCents/100).toFixed(2) : ""; $("planAnnualPrice").dataset.edited = "false";
    for (const id of ["planPrice", "planAnnualPrice"]) $(id).readOnly = Boolean(plan && ["cardapio", "foundation"].includes(plan.code));
    $("planMaxUsers").value = plan?.max_users ?? "";
    $("planDescription").value = plan?.description || "";
    $("planFeatures").value = (Array.isArray(plan?.features) ? plan.features : []).join("\n");
    $("planFeatured").checked = Boolean(plan?.featured); $("planActive").checked = plan?.active !== false;
    $("planDisplayOrder").value = plan?.display_order ?? 10;
    $("planModalTitle").textContent = plan ? `Editar plano ${plan.name}` : "Criar novo plano";
    $("savePlanButton").textContent = plan ? "Salvar plano" : "Criar plano";
    openAdminModal("planModal");
}

async function savePlan(event) {
    event.preventDefault();
    if ($("savePlanButton").disabled) return;
    const users = optionalPositiveInteger($("planMaxUsers").value), monthly = Number($("planPrice").value), annual = Number($("planAnnualPrice").value);
    if (Number.isNaN(users) || !(monthly > 0) || !(annual > 0) || annual > monthly*12) {
        $("planFormMessage").textContent = "Confira os preços. O anual deve ser de até 12 mensalidades. Use um limite inteiro maior que zero ou deixe vazio para ilimitado.";
        $("planFormMessage").className = "form-message error"; return;
    }
    const payload = { id: $("planId").value || null, code: $("planCode").value.trim().toLowerCase(), name: $("planName").value.trim(), offer_code: $("planOffer").value,
        monthly_fee: monthly, annual_fee: annual, description: $("planDescription").value.trim(),
        features: $("planFeatures").value.split("\n").map(item => item.trim()).filter(Boolean), featured: $("planFeatured").checked,
        active: $("planActive").checked, display_order: Number($("planDisplayOrder").value), max_users: users };
    $("savePlanButton").disabled = true; $("planFormMessage").textContent = "Salvando plano...";
    try {
        const { error } = await supabaseClient.rpc("platform_save_menu_plan", { payload });
        if (error) throw error;
        await loadData(); populateSelectors(); refreshViews(); closeModals();
    } catch (error) {
        $("planFormMessage").textContent = ["22023", "23505", "23514", "42501"].includes(error?.code) ? error.message : "Não foi possível salvar o plano. Confira sua conexão e tente novamente.";
        $("planFormMessage").className = "form-message error";
    } finally { $("savePlanButton").disabled = false; }
}

const billingStatusLabels = { draft: "Rascunho", open: "Em aberto", overdue: "Atrasada", paid: "Paga", void: "Cancelada", refunded: "Devolvida", partially_refunded: "Devolução parcial" };
function effectiveInvoiceStatus(invoice) {
    return invoice.status === "open" && invoice.due_date < new Date().toISOString().slice(0, 10) ? "overdue" : invoice.status;
}
function invoiceBusiness(invoice) {
    const customer = billingCustomers.find((item) => item.id === invoice.billing_customer_id);
    return businesses.find((item) => item.id === customer?.saas_client_id);
}
function renderBilling() {
    if (!$('billingTableBody')) return;
    const selectedStatus = $('billingStatusFilter').value;
    const filtered = invoices.filter((invoice) => selectedStatus === "all" || effectiveInvoiceStatus(invoice) === selectedStatus);
    const approvedPayments = payments.filter((payment) => ["approved", "partially_refunded", "refunded"].includes(payment.status));
    $('billingReceived').textContent = moneyPrecise.format(approvedPayments.reduce((sum, item) => sum + Number(item.gross_amount), 0));
    $('billingOpen').textContent = moneyPrecise.format(invoices.filter((item) => effectiveInvoiceStatus(item) === "open").reduce((sum, item) => sum + Number(item.total) - Number(item.paid_total), 0));
    $('billingOverdue').textContent = moneyPrecise.format(invoices.filter((item) => effectiveInvoiceStatus(item) === "overdue").reduce((sum, item) => sum + Number(item.total) - Number(item.paid_total), 0));
    $('billingBenefits').textContent = moneyPrecise.format(invoices.reduce((sum, item) => sum + Number(item.discount_total) + Number(item.credit_total), 0));
    $('billingRefunded').textContent = moneyPrecise.format(refunds.filter((item) => ["approved", "processed"].includes(item.status)).reduce((sum, item) => sum + Number(item.amount), 0));
    $('billingTableBody').innerHTML = filtered.map((invoice) => {
        const business = invoiceBusiness(invoice), status = effectiveInvoiceStatus(invoice);
        const invoicePayments = payments.filter((item) => item.invoice_id === invoice.id);
        const refundablePayment = invoicePayments.find((payment) => {
            const returned = refunds.filter((item) => item.payment_id === payment.id && ["requested", "approved", "processed"].includes(item.status)).reduce((sum, item) => sum + Number(item.amount), 0);
            return ["approved", "partially_refunded"].includes(payment.status) && returned < Number(payment.gross_amount);
        });
        const balance = Number(invoice.total) - Number(invoice.paid_total);
        return `<tr><td><strong>${escapeHtml(invoice.invoice_number)}</strong></td><td>${escapeHtml(business?.name || "Cliente removido")}</td><td>${shortDate.format(new Date(`${invoice.issue_date}T00:00:00Z`))}</td><td>${shortDate.format(new Date(`${invoice.due_date}T00:00:00Z`))}</td><td>${moneyPrecise.format(invoice.total)}</td><td>${moneyPrecise.format(invoice.paid_total)}</td><td><span class="billing-status ${status}">${escapeHtml(invoice.is_monthly_waived ? "Abonada" : billingStatusLabels[status] || status)}</span></td><td><div class="admin-row-actions">${balance > 0 && !["void", "refunded"].includes(status) ? `<button data-billing-action="pay" data-id="${invoice.id}">Baixar</button>` : ""}${refundablePayment ? `<button data-billing-action="refund" data-id="${refundablePayment.id}">Devolver</button>` : ""}</div></td></tr>`;
    }).join("");
    $('billingEmpty').classList.toggle("hidden", filtered.length > 0);
    $('billingTableWrap').classList.toggle("hidden", filtered.length === 0);
}

const roleLabels = { owner: "Proprietário", admin: "Gestor", employee: "Funcionário", client: "Cliente final" };
function renderUsers() {
    if (!$("usersTableBody") || !$("userBusinessFilter")) return;
    const filter = $("userBusinessFilter").value;
    const filtered = users.filter((user) => filter === "all" || user.barbershop_id === filter);
    $("usersTableBody").innerHTML = filtered.map((user) => { const business = businesses.find((item) => item.barbershop_id === user.barbershop_id); return `<tr><td><strong>${escapeHtml(user.full_name)}</strong></td><td>${escapeHtml(user.email || "—")}</td><td>${escapeHtml(business?.name || "Sem vínculo")}</td><td><span class="plan-badge">${escapeHtml(roleLabels[user.role] || user.role)}</span></td><td><span class="${user.active ? "active-badge" : "suspended-badge"}">${user.active ? "Ativo" : "Inativo"}</span></td><td><div class="admin-row-actions">${business && isMenuBusiness(business) ? `<button data-user-action="edit" data-id="${user.id}">${adminIcon("edit")}Editar</button><button data-user-action="reset-password" data-id="${user.id}">Gerar senha temporária</button><button data-user-action="toggle" data-id="${user.id}">${user.active ? "Desativar" : "Ativar"}</button><button class="danger" data-user-action="delete" data-id="${user.id}">${adminIcon("archive")}Arquivar</button>` : '<span class="admin-muted">Registro histórico. Ações de acesso indisponíveis.</span>'}</div></td></tr>`; }).join("");
    $("usersEmpty").classList.toggle("hidden", filtered.length > 0);
}

function subscriptionFor(business, product) {
    const customer = billingCustomers.find((item) => item.saas_client_id === business?.id);
    return subscriptions.find((item) => item.billing_customer_id === customer?.id && item.product_id === product.id && item.status !== "cancelled");
}
const productStatusLabels = { trial: "Teste", active: "Ativo", pending_activation: "Pendente", past_due: "Em atraso", grace_period: "Carência", suspended: "Suspenso", cancelled: "Cancelado" };
function renderProductAccess() {
    if (!$('productAccessTableBody')) return;
    const business = businesses.find((item) => item.id === $('productBusinessFilter').value) || businesses.find(isMenuBusiness);
    if (!business) { $('productAccessTableBody').innerHTML = '<tr><td colspan="5">Nenhum negócio com catálogo cadastrado. Use “Criar vitrine” na área Negócios para começar.</td></tr>'; return; }
    $('productAccessTableBody').innerHTML = products.map((product) => {
        const subscription = subscriptionFor(business,product);
        const plan = plans.find((item) => item.id === subscription?.plan_id) || plans.find((item) => item.product_id === product.id && item.active !== false);
        const status = subscription?.status || 'not_subscribed';
        const canActivate = business && plan && product.code === 'menu';
        let action = subscription
            ? `<button data-product-action="change_offer" data-product-code="${product.code}">Alterar plano</button><button type="button" data-subscription-adjustment="refund" data-subscription-id="${subscription.id}">Devolver mensalidade</button><button type="button" data-subscription-adjustment="waive" data-subscription-id="${subscription.id}">Abonar mensalidade</button><button class="danger" data-product-action="cancel" data-product-code="${product.code}" data-plan-id="${plan?.id || ''}">Cancelar</button>`
            : canActivate ? `<button data-product-action="activate" data-product-code="${product.code}" data-plan-id="${plan.id}">Ativar</button>` : '<span>Plano indisponível</span>';
        if (subscription?.tester_kind) action = `<button data-product-action="change_offer" data-product-code="${product.code}">Alterar plano</button>`;
        if (subscription) action += `<button type="button" data-tester-subscription="${subscription.id}">${subscription.tester_kind ? 'Consultar isenção' : 'Configurar isenção'}</button>`;
        const exemption = subscription?.tester_kind === 'alpha' ? 'Alpha · isenção permanente' : subscription?.tester_kind === 'beta' ? 'Beta · sem cobrança até revogação' : '';
        return `<tr><td><strong>${escapeHtml(product.name)}</strong><br><small>${escapeHtml(product.launch_state)}</small></td><td><select data-admin-offer aria-label="Plano do negócio">${plans.filter(item => item.product_id === product.id && (item.active !== false || item.id === plan?.id)).map(item => `<option value="${escapeHtml(item.id)}"${item.id === plan?.id ? ' selected' : ''}>${escapeHtml(item.name)} · ${money.format(item.monthly_fee)}/mês · ${OgritechOffers.format(OgritechOffers.forPlan(item).annualCents)}/ano</option>`).join('')}</select><small>${exemption || 'Teste único de 14 dias; trocas preservam o prazo.'}</small></td><td>${subscription ? moneyPrecise.format(subscription.base_amount) : '—'}</td><td><span class="${subscription ? 'active-badge' : 'suspended-badge'}">${escapeHtml(productStatusLabels[status] || 'Não contratado')}</span></td><td><div class="admin-row-actions">${action}</div></td></tr>`;
    }).join('');
}

function openTesterAccess(id) {
    const subscription = subscriptions.find(item => item.id === id);
    if (!subscription) return;
    const customer = billingCustomers.find(item => item.id === subscription.billing_customer_id);
    const business = businesses.find(item => item.id === customer?.saas_client_id);
    $('testerSubscriptionId').value = id;
    $('testerBusinessName').textContent = business?.name || 'Negócio';
    $('testerKind').value = subscription.tester_kind || '';
    $('testerNote').value = subscription.tester_note || '';
    $('testerKind').disabled = subscription.tester_kind === 'alpha';
    $('testerNote').readOnly = subscription.tester_kind === 'alpha';
    $('saveTesterAccess').hidden = subscription.tester_kind === 'alpha';
    $('testerAccessMessage').textContent = subscription.tester_kind === 'alpha' ? 'A isenção Alpha é permanente e não pode ser removida.' : '';
    openAdminModal('testerAccessModal');
}

async function saveTesterAccess(event) {
    event.preventDefault();
    const button = $('saveTesterAccess');
    if (button.disabled) return;
    const id = $('testerSubscriptionId').value, kind = $('testerKind').value || null;
    const current = subscriptions.find(item => item.id === id);
    if (!kind && current?.tester_kind !== 'beta') { $('testerAccessMessage').textContent = 'Selecione Alpha ou Beta para conceder uma isenção.'; return; }
    button.disabled = true; $('testerAccessMessage').textContent = 'Salvando isenção...';
    try {
        const { error } = await supabaseClient.rpc('platform_set_tester_access', { target_subscription_id: id, kind, note: $('testerNote').value.trim() });
        if (error) throw error;
        const selected = $('productBusinessFilter').value;
        await loadData(); populateSelectors(); $('productBusinessFilter').value = selected; refreshViews(); closeModals();
    } catch (error) { $('testerAccessMessage').textContent = error?.message || 'Não foi possível salvar a isenção.'; }
    finally { button.disabled = false; }
}

async function changeProductSubscription(button) {
    const business = businesses.find((item) => item.id === $('productBusinessFilter').value) || businesses.find(isMenuBusiness);
    if (!business || button.dataset.productCode !== 'menu') return;
    if (button.dataset.productAction === 'change_offer') {
        const selectedPlan = plans.find(plan => plan.id === button.closest('tr').querySelector('[data-admin-offer]').value);
        if (!selectedPlan || selectedPlan.active === false) return alert('Escolha um plano disponível.');
        const offer = OgritechOffers.forPlan(selectedPlan).code;
        button.disabled = true;
        const { data, error } = await supabaseClient.functions.invoke('ogritech-billing', { body: { action: 'change_offer', product: 'menu', barbershop_id: business.barbershop_id, offer, plan_id: selectedPlan.id } });
        button.disabled = false;
        if (error || data?.error) return alert(await OgritechOffers.errorMessage({data,error}, 'Não foi possível alterar o plano.'));
        await loadData(); populateSelectors(); refreshViews(); return;
    }
    const cancelling = button.dataset.productAction === 'cancel';
    if (cancelling && !confirm(`Cancelar somente o acesso ao catálogo de ${business.name}? O histórico de pedidos será preservado.`)) return;
    button.disabled = true;
    const { error } = await supabaseClient.rpc('platform_set_product_subscription', {
        target_saas_client_id: business.id,
        target_product_code: button.dataset.productCode,
        target_plan_id: cancelling ? button.dataset.planId : button.closest("tr").querySelector("[data-admin-offer]").value,
        target_status: cancelling ? 'cancelled' : 'active',
        target_base_amount: null
    });
    button.disabled = false;
    if (error) return alert(error.message || 'Não foi possível alterar o produto.');
    await loadData(); populateSelectors(); refreshViews();
}

function refreshViews() { renderSummary(); renderSegments(); renderBusinesses(); renderPlans(); renderProductAccess(); renderUsers(); renderBilling(); decorateAdminTables(); }
function populateSelectors() {
    const selectionIds = ["segmentFilter", "userBusinessFilter", "productBusinessFilter", "invoiceBusiness"];
    const priorSelection = Object.fromEntries(selectionIds.map((id) => [id, $(id)?.value]));
    const availableSegments = Object.keys(SEGMENTS).filter(value => !OgritechCatalogProfiles.segment(value) || segmentKey(value) === value);
    $("businessSegment").innerHTML = availableSegments.map((segment) => `<option value="${escapeHtml(segment)}">${escapeHtml(OgritechCatalogProfiles.label(segment))}</option>`).join("");
    const segments = [...new Set([...availableSegments, ...businesses.map((business) => segmentKey(business.segment)).filter(Boolean)])];
    $("segmentFilter").innerHTML = '<option value="all">Todos os segmentos</option>' + segments.map((segment) => `<option value="${escapeHtml(segment)}">${escapeHtml(OgritechCatalogProfiles.label(segment))}</option>`).join("");
    const menuProduct = products.find((product) => product.code === 'menu');
    $("businessPlan").innerHTML = plans.filter((plan) => plan.product_id === menuProduct?.id && plan.active !== false).map((plan) => `<option value="${escapeHtml(plan.name)}" data-price="${plan.monthly_fee}">${escapeHtml(plan.name)}</option>`).join("");
    const businessOptions = businesses.filter((business) => business.barbershop_id && isMenuBusiness(business)).map((business) => `<option value="${business.barbershop_id}">${escapeHtml(business.name)}</option>`).join("");
    if ($("userBusiness")) $("userBusiness").innerHTML = businessOptions;
    if ($("userBusinessFilter")) $("userBusinessFilter").innerHTML = '<option value="all">Todos os negócios</option>' + businessOptions;
    if ($("invoiceBusiness")) $("invoiceBusiness").innerHTML = businesses.filter((business) => business.status !== "Arquivado" && isMenuBusiness(business)).map((business) => `<option value="${business.id}">${escapeHtml(business.name)}</option>`).join("");
    if ($("productBusinessFilter")) $("productBusinessFilter").innerHTML = businesses.filter((business) => business.barbershop_id && isMenuBusiness(business)).map((business) => `<option value="${business.id}">${escapeHtml(business.name)}</option>`).join("");
    selectionIds.forEach((id) => { const select = $(id); if (select && [...select.options].some((option) => option.value === priorSelection[id])) select.value = priorSelection[id]; });
}

function isoDateWithOffset(days) { const date = new Date(); date.setDate(date.getDate() + days); return date.toISOString().slice(0, 10); }
function updateInvoicePreview() {
    const subtotal = Number($('invoiceQuantity').value || 0) * Number($('invoiceUnitAmount').value || 0);
    const total = Math.max(0, subtotal - Number($('invoiceDiscount').value || 0) - Number($('invoiceCredit').value || 0));
    $('invoicePreviewTotal').textContent = moneyPrecise.format(total);
}
function syncInvoiceBusiness() {
    const business = businesses.find((item) => item.id === $('invoiceBusiness').value);
    if (!business) return;
    if ($('invoiceItemType').value === 'subscription') {
        $('invoiceDescription').value = `Mensalidade ${business.plan}`;
        $('invoiceUnitAmount').value = Number(business.monthly_fee).toFixed(2);
    }
    updateInvoicePreview();
}
function openInvoiceForm(businessId = '') {
    $('invoiceForm').reset(); $('invoiceFormMessage').textContent = ''; $('invoiceDueDate').value = isoDateWithOffset(7); $('invoiceQuantity').value = '1'; $('invoiceDiscount').value = '0'; $('invoiceCredit').value = '0';
    if (businessId) $('invoiceBusiness').value = businessId;
    syncInvoiceBusiness(); $('invoiceModal').classList.remove('hidden');
}
async function saveInvoice(event) {
    event.preventDefault();
    const quantity = Number($('invoiceQuantity').value), unitAmount = Number($('invoiceUnitAmount').value), discount = Number($('invoiceDiscount').value || 0), credit = Number($('invoiceCredit').value || 0);
    if (discount + credit > quantity * unitAmount) { $('invoiceFormMessage').textContent = 'Desconto e crédito não podem superar o subtotal.'; $('invoiceFormMessage').className = 'form-message error'; return; }
    $('saveInvoiceButton').disabled = true; $('invoiceFormMessage').textContent = 'Gerando fatura...';
    const { error } = await supabaseClient.rpc('platform_create_invoice', { target_saas_client_id: $('invoiceBusiness').value, invoice_due_date: $('invoiceDueDate').value, invoice_items: [{ item_type: $('invoiceItemType').value, description: $('invoiceDescription').value.trim(), quantity, unit_amount: unitAmount }], invoice_discount: discount, invoice_credit: credit, invoice_notes: $('invoiceNotes').value.trim() });
    $('saveInvoiceButton').disabled = false;
    if (error) { $('invoiceFormMessage').textContent = error.message || 'Não foi possível gerar a fatura.'; $('invoiceFormMessage').className = 'form-message error'; return; }
    await loadData(); refreshViews(); closeModals(); location.hash = "billing"; selectAdminView(true);
}
function openPaymentForm(invoice) {
    const balance = Number(invoice.total) - Number(invoice.paid_total);
    $('paymentForm').reset(); $('paymentFormMessage').textContent = ''; $('paymentInvoiceId').value = invoice.id; $('paymentAmount').value = balance.toFixed(2); $('paymentFee').value = '0';
    $('paymentInvoiceMeta').textContent = `${invoice.invoice_number} • saldo ${moneyPrecise.format(balance)}`; $('paymentModal').classList.remove('hidden');
}
async function savePayment(event) {
    event.preventDefault(); $('savePaymentButton').disabled = true; $('paymentFormMessage').textContent = 'Registrando recebimento...';
    const { error } = await supabaseClient.rpc('platform_record_payment', { target_invoice_id: $('paymentInvoiceId').value, payment_method: $('paymentMethod').value, payment_amount: Number($('paymentAmount').value), payment_fee: Number($('paymentFee').value || 0), payment_provider: 'manual', external_id: $('paymentExternalId').value.trim() || null });
    $('savePaymentButton').disabled = false;
    if (error) { $('paymentFormMessage').textContent = error.message || 'Não foi possível registrar o pagamento.'; $('paymentFormMessage').className = 'form-message error'; return; }
    await loadData(); refreshViews(); closeModals();
}
function openRefundForm(payment) {
    const returned = refunds.filter((item) => item.payment_id === payment.id && ["requested", "approved", "processed"].includes(item.status)).reduce((sum, item) => sum + Number(item.amount), 0), available = Number(payment.gross_amount) - returned;
    $('refundForm').reset(); $('refundFormMessage').textContent = ''; $('refundPaymentId').value = payment.id; $('refundAmount').value = available.toFixed(2); $('refundAmount').max = available.toFixed(2); $('refundPaymentMeta').textContent = `Disponível para devolução: ${moneyPrecise.format(available)}`; $('refundModal').classList.remove('hidden');
}
async function saveRefund(event) {
    event.preventDefault(); $('saveRefundButton').disabled = true; $('refundFormMessage').textContent = 'Registrando devolução...';
    const { error } = await supabaseClient.rpc('platform_register_refund', { target_payment_id: $('refundPaymentId').value, refund_amount: Number($('refundAmount').value), refund_kind: $('refundType').value, refund_reason: $('refundReason').value.trim() });
    $('saveRefundButton').disabled = false;
    if (error) { $('refundFormMessage').textContent = error.message || 'Não foi possível registrar a devolução.'; $('refundFormMessage').className = 'form-message error'; return; }
    await loadData(); refreshViews(); closeModals();
}

function selectExistingBusinessValue(id, value) {
    const select = $(id);
    if (value && ![...select.options].some((option) => option.value === value)) {
        select.append(new Option(value, value));
    }
    select.value = value || "";
}

function openBusinessForm(business = null) {
    $("businessPlan").disabled = Boolean(business); $("businessPrice").readOnly = Boolean(business); $("businessPlan").title = "Altere o plano na área Soluções e acessos.";
    $("businessForm").reset(); $("businessFormMessage").textContent = ""; $("businessId").value = business?.id || "";
    $("businessModalTitle").textContent = business ? "Editar negócio" : "Cadastrar novo negócio";
    $("businessEmail").required = !business;
    if (business) {
        $("businessName").value = business.name; selectExistingBusinessValue("businessSegment", business.segment); $("businessOwner").value = business.contact_name;
        $("businessEmail").value = business.owner_email || ""; $("businessPhone").value = business.phone || ""; if (![...$("businessPlan").options].some((option) => option.value === business.plan)) { const option = new Option(business.plan + " (histórico)", business.plan); $("businessPlan").append(option); }
        $("businessPlan").value = business.plan;
        $("businessPrice").value = business.monthly_fee; selectExistingBusinessValue("businessOrigin", business.origin); $("businessNotes").value = business.notes || "";
    } else syncPlanPrice();
    openAdminModal("businessModal");
}

function openBusinessDetail(business) {
    selectedBusinessId = business.id; $("detailBusinessName").textContent = business.name;
    $("detailBusinessMeta").textContent = `${OgritechCatalogProfiles.label(business.segment)} • ${business.plan} • ${business.status}`;
    $("detailOperateButton").disabled = !canOperateMenu(business);
    $("detailAddUserButton").disabled = !isMenuBusiness(business);
    $("detailStatusButton").disabled = !isMenuBusiness(business);
    $("detailBillingButton").disabled = !isMenuBusiness(business);
    $("detailStats").innerHTML = `<article><span>Produto</span><strong>${isMenuBusiness(business) ? escapeHtml(business.plan) : "Histórico"}</strong></article><article><span>Acesso operacional</span><strong>${canOperateMenu(business) ? "Liberado" : "Indisponível"}</strong></article><article><span>Mensalidade cadastrada</span><strong>${money.format(business.monthly_fee || 0)}</strong></article><article><span>Origem</span><strong>${escapeHtml(business.origin)}</strong></article>`;
    $("detailInformation").innerHTML = `<p><span>Responsável</span><strong>${escapeHtml(business.contact_name)}</strong></p><p><span>E-mail</span><strong>${escapeHtml(business.owner_email || "Não informado")}</strong></p><p><span>Telefone</span><strong>${escapeHtml(business.phone || "Não informado")}</strong></p><p><span>Convite</span><strong>${escapeHtml(business.invite_status || "Pendente")}</strong></p><p class="full-detail"><span>Observações</span><strong>${escapeHtml(business.notes || "Sem observações")}</strong></p>`;
    $("detailStatusButton").textContent = business.status === "Ativo" ? "Suspender" : "Reativar";
    openAdminModal("businessDetailModal");
}

let modalOpener = null;
function openAdminModal(id) {
    if (!document.activeElement?.closest(".platform-modal")) modalOpener = document.activeElement;
    const modal = $(id); modal.classList.remove("hidden"); document.body.classList.add("admin-modal-open");
    const focusTarget = modal.querySelector("input:not([type=hidden]),select,textarea,button"); focusTarget?.focus();
}
function closeModals() {
    document.querySelectorAll(".platform-modal").forEach((modal) => modal.classList.add("hidden"));
    document.body.classList.remove("admin-modal-open"); $("temporaryPasswordValue").value = ""; modalOpener?.focus();
}
function syncPlanPrice() { const option = $("businessPlan").selectedOptions[0]; if (option) $("businessPrice").value = option.dataset.price; }

async function saveBusiness(event) {
    event.preventDefault(); const id = $("businessId").value;
    const ownerEmail = $("businessEmail").value.trim().toLowerCase();
    if (!id && !ownerEmail) { $("businessFormMessage").textContent = "Informe o e-mail para convidar o responsável pelo novo negócio."; $("businessFormMessage").className = "form-message error"; return; }
    const payload = { name: $("businessName").value.trim(), segment: $("businessSegment").value, contact_name: $("businessOwner").value.trim(), owner_email: ownerEmail || null, phone: $("businessPhone").value.trim() || null, plan: $("businessPlan").value, monthly_fee: Number($("businessPrice").value), origin: $("businessOrigin").value, notes: $("businessNotes").value.trim() || null };
    if (!id) payload.invite_status = "Pendente";
    $("saveBusinessButton").disabled = true; $("businessFormMessage").textContent = "Salvando...";
    let error;
    if (id) {
        const current = businesses.find((item) => item.id === id);
        ({ error } = await supabaseClient.from("saas_clients").update(payload).eq("id", id));
        if (!error && current?.barbershop_id) ({ error } = await supabaseClient.from("barbershops").update({ name: payload.name }).eq("id", current.barbershop_id));
    } else {
        ({ error } = await supabaseClient.rpc("platform_create_business", { business_name: payload.name, business_segment: payload.segment, responsible_name: payload.contact_name, responsible_email: payload.owner_email, business_phone: payload.phone || "", plan_name: payload.plan, plan_price: payload.monthly_fee, business_origin: payload.origin, business_notes: payload.notes || "" }));
    }
    $("saveBusinessButton").disabled = false;
    if (error) { $("businessFormMessage").textContent = error.code === "23505" ? "Já existe um negócio com esse nome ou e-mail." : "Não foi possível salvar o negócio."; $("businessFormMessage").className = "form-message error"; return; }
    await loadData(); populateSelectors(); refreshViews(); closeModals();
}

async function toggleBusinessStatus(business) {
    const status = business.status === "Ativo" ? "Suspenso" : "Ativo";
    const { error } = await supabaseClient.from("saas_clients").update({ status }).eq("id", business.id);
    if (error) return alert("Não foi possível alterar o status.");
    await loadData(); refreshViews(); closeModals();
}

async function deleteBusiness(business) {
    if (!confirm(`Arquivar ${business.name}? Os acessos serão bloqueados e os dados ficarão preservados conforme a política de retenção.`)) return;
    let error;
    if (business.barbershop_id) {
        const result = await supabaseClient.functions.invoke("platform-users", { body: { action: "delete_business", barbershop_id: business.barbershop_id } });
        error = result.error || (result.data?.error ? new Error(result.data.error) : null);
    } else ({ error } = await supabaseClient.from("saas_clients").update({ status: "Arquivado", deleted_at: new Date().toISOString() }).eq("id", business.id));
    if (error) return alert("Não foi possível arquivar o negócio.");
    await loadData(); populateSelectors(); refreshViews();
}

function openBusinessMenu(business) {
    const menu = businessMenus.find((item) => item.barbershop_id === business.barbershop_id);
    if (!menu?.slug) return alert("Este negócio ainda não possui um cardápio público configurado.");
    window.open(environmentUrl(`cardapio/?empresa=${encodeURIComponent(menu.slug)}&origem=administracao`), "_blank", "noopener,noreferrer");
}

function operateBusiness(business) {
    if (!canOperateMenu(business)) return alert("Este cadastro não tem acesso ativo ao catálogo. Consulte a assinatura do negócio.");
    if (!business.barbershop_id) return alert("Este cadastro ainda não está vinculado a uma unidade operacional.");
    sessionStorage.setItem("ogritechMasterMode", "true");
    sessionStorage.setItem("ogritechMasterBusinessId", business.barbershop_id);
    sessionStorage.setItem("ogritechMasterBusinessName", business.name);
    sessionStorage.setItem("japaBarbershopId", business.barbershop_id);
    sessionStorage.setItem("japaRole", "owner");
    sessionStorage.setItem("japaUserRole", "Master Ogritech");
    window.location.assign(environmentUrl("painel/"));
}

function updateEmployeeFields() { document.querySelectorAll(".employee-field").forEach((field) => field.classList.toggle("hidden", $("userRole").value !== "employee")); }
function generateTemporaryPassword() { const bytes = crypto.getRandomValues(new Uint8Array(12)); return `Og!${Array.from(bytes, (value) => value.toString(36).padStart(2, "0")).join("")}aA7`; }
function showTemporaryPassword(password) { $("temporaryPasswordValue").value = password; $("temporaryPasswordMessage").textContent = ""; openAdminModal("temporaryPasswordModal"); $("temporaryPasswordValue").focus(); $("temporaryPasswordValue").select(); }
function openUserForm(businessId = "", user = null) { if (!$("userForm")) return alert("Atualize a página para carregar o módulo de usuários."); $("userForm").reset(); $("userFormMessage").textContent = ""; $("userId").value = user?.id || ""; $("userModalTitle").textContent = user ? "Editar usuário" : "Adicionar usuário"; $("saveUserButton").textContent = user ? "Salvar alterações" : "Enviar convite"; if (businessId) $("userBusiness").value = businessId; if (user) { $("userBusiness").value = user.barbershop_id; $("userRole").value = user.role; $("userName").value = user.full_name; $("userEmail").value = user.email; } updateEmployeeFields(); openAdminModal("userModal"); }
async function saveUser(event) {
    event.preventDefault(); $("saveUserButton").disabled = true; $("userFormMessage").textContent = $("userId").value ? "Salvando alterações..." : "Enviando convite...";
    const { data, error } = await supabaseClient.functions.invoke("platform-users", { body: { action: $("userId").value ? "update" : "invite", user_id: $("userId").value || undefined, barbershop_id: $("userBusiness").value, role: $("userRole").value, full_name: $("userName").value.trim(), email: $("userEmail").value.trim().toLowerCase(), specialty: $("userSpecialty").value.trim(), commission: Number($("userCommission").value || 0) } });
    $("saveUserButton").disabled = false;
    if (error || data?.error) { $("userFormMessage").textContent = data?.error || "Não foi possível enviar o convite."; $("userFormMessage").className = "form-message error"; return; }
    await loadData(); populateSelectors(); refreshViews(); closeModals();
}

function bindEvents() {
    $("businessSearch").addEventListener("input", () => { renderBusinesses(); decorateAdminTables(); }); $("segmentFilter").addEventListener("change", () => { renderBusinesses(); decorateAdminTables(); }); $("businessScope").addEventListener("change", () => { renderBusinesses(); decorateAdminTables(); });
    $("newBusinessButton").addEventListener("click", () => window.location.assign(environmentUrl("criar-cardapio/"))); $("businessPlan").addEventListener("change", syncPlanPrice); $("businessForm").addEventListener("submit", saveBusiness);
    $("plansGrid").addEventListener("click", (event) => { const button = event.target.closest("[data-edit-plan]"); if (button) openPlanForm(plans.find((plan) => plan.id === button.dataset.editPlan)); });
    $("planForm").addEventListener("submit", savePlan);
    $("newPlanButton").addEventListener("click", () => openPlanForm());
    $("planCode").addEventListener("input", () => { $("planCode").dataset.edited = "true"; });
    $("planName").addEventListener("input", () => { if (!$("planId").value && $("planCode").dataset.edited !== "true") $("planCode").value = $("planName").value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0,64); });
    $("planAnnualPrice").addEventListener("input", () => { $("planAnnualPrice").dataset.edited = "true"; });
    $("planPrice").addEventListener("input", () => { if (!$("planId").value && $("planAnnualPrice").dataset.edited !== "true") $("planAnnualPrice").value = (Number($("planPrice").value)*10).toFixed(2); });
    document.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", closeModals));
    document.querySelectorAll(".platform-modal").forEach((modal) => modal.addEventListener("click", (event) => { if (event.target === modal) closeModals(); }));
    $("businessTableBody").addEventListener("click", (event) => { const button = event.target.closest("[data-action]"); if (!button) return; const business = businesses.find((item) => item.id === button.dataset.id); if (!business) return; if (button.dataset.action === "detail") openBusinessDetail(business); if (button.dataset.action === "operate") operateBusiness(business); if (button.dataset.action === "open-menu") openBusinessMenu(business); if (button.dataset.action === "edit") openBusinessForm(business); if (button.dataset.action === "delete") deleteBusiness(business); });
    $("detailEditButton").addEventListener("click", () => { const business = businesses.find((item) => item.id === selectedBusinessId); closeModals(); openBusinessForm(business); });
    $("detailStatusButton").addEventListener("click", () => {
        const business = businesses.find((item) => item.id === selectedBusinessId);
        if (business) toggleBusinessStatus(business);
    });
    $("detailOperateButton")?.addEventListener("click", () => { const business = businesses.find((item) => item.id === selectedBusinessId); if (business) operateBusiness(business); });
    $("detailAddUserButton")?.addEventListener("click", () => { const business = businesses.find((item) => item.id === selectedBusinessId); closeModals(); openUserForm(business?.barbershop_id); });
    $("detailBillingButton")?.addEventListener("click", () => { closeModals(); openInvoiceForm(selectedBusinessId); });
    $("newInvoiceButton")?.addEventListener("click", () => openInvoiceForm());
    $("billingStatusFilter")?.addEventListener("change", () => { renderBilling(); decorateAdminTables(); });
    $("productBusinessFilter")?.addEventListener("change", () => { renderProductAccess(); decorateAdminTables(); });
    $("productAccessTableBody")?.addEventListener("click", (event) => { const button=event.target.closest('[data-product-action]'); if (button) changeProductSubscription(button); });
    $("productAccessTableBody")?.addEventListener("click", event => { const button = event.target.closest('[data-tester-subscription]'); if (button) openTesterAccess(button.dataset.testerSubscription); });
    $("testerAccessForm")?.addEventListener("submit", saveTesterAccess);
    $("invoiceBusiness")?.addEventListener("change", syncInvoiceBusiness);
    $("productAccessTableBody")?.addEventListener("click", event => {
        const button = event.target.closest("[data-subscription-adjustment]"); if (!button) return;
        const business = businesses.find(item => item.id === $("productBusinessFilter").value) || businesses.find(isMenuBusiness);
        window.OgritechSubscriptionAdjustments?.open(button.dataset.subscriptionId, button.dataset.subscriptionAdjustment, business?.name || "Cliente", business?.contact_name || business?.name || "", async () => {
            await loadData(); populateSelectors(); if (business) $("productBusinessFilter").value = business.id; refreshViews();
        });
    });
    $("invoiceItemType")?.addEventListener("change", () => { if ($('invoiceItemType').value === 'subscription') syncInvoiceBusiness(); else { $('invoiceDescription').value = ''; $('invoiceUnitAmount').value = ''; updateInvoicePreview(); } });
    ["invoiceQuantity", "invoiceUnitAmount", "invoiceDiscount", "invoiceCredit"].forEach((id) => $(id)?.addEventListener("input", updateInvoicePreview));
    $("invoiceForm")?.addEventListener("submit", saveInvoice); $("paymentForm")?.addEventListener("submit", savePayment); $("refundForm")?.addEventListener("submit", saveRefund);
    $("billingTableBody")?.addEventListener("click", (event) => { const button = event.target.closest("[data-billing-action]"); if (!button) return; if (button.dataset.billingAction === "pay") { const invoice = invoices.find((item) => item.id === button.dataset.id); if (invoice) openPaymentForm(invoice); } else { const payment = payments.find((item) => item.id === button.dataset.id); if (payment) openRefundForm(payment); } });
    $("newUserButton")?.addEventListener("click", () => openUserForm()); $("userRole")?.addEventListener("change", updateEmployeeFields); $("userForm")?.addEventListener("submit", saveUser); $("userBusinessFilter")?.addEventListener("change", () => { renderUsers(); decorateAdminTables(); });
    $("usersTableBody")?.addEventListener("click", async (event) => { const button = event.target.closest("[data-user-action]"); if (!button) return; const user = users.find((item) => item.id === button.dataset.id); if (!user) return; if (button.dataset.userAction === "edit") return openUserForm(user.barbershop_id, user); if (button.dataset.userAction === "reset-password") { if (!confirm(`Gerar uma nova senha temporária para ${user.full_name}? A senha atual deixará de funcionar.`)) return; const temporaryPassword = generateTemporaryPassword(); button.disabled = true; const result = await supabaseClient.functions.invoke("platform-users", { body: { action: "reset_password", user_id: user.id, temporary_password: temporaryPassword } }); button.disabled = false; if (result.error || result.data?.error) return alert(result.data?.error || "Não foi possível redefinir a senha."); showTemporaryPassword(temporaryPassword); return; } if (button.dataset.userAction === "toggle") { const result = await supabaseClient.functions.invoke("platform-users", { body: { action: "set_active", user_id: user.id, active: !user.active } }); if (result.error || result.data?.error) return alert("Não foi possível alterar o usuário."); } else if (button.dataset.userAction === "delete") { if (!confirm(`Arquivar o acesso de ${user.full_name}? O histórico será preservado.`)) return; const result = await supabaseClient.functions.invoke("platform-users", { body: { action: "delete", user_id: user.id } }); if (result.error || result.data?.error) return alert("Não foi possível arquivar o usuário."); } await loadData(); refreshViews(); });
    $("copyTemporaryPassword")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText($("temporaryPasswordValue").value); $("temporaryPasswordMessage").textContent = "Senha copiada."; } catch { $("temporaryPasswordValue").focus(); $("temporaryPasswordValue").select(); $("temporaryPasswordMessage").textContent = "Selecione e copie a senha manualmente."; } });
    $("platformLogout").addEventListener("click", async () => { const loginUrl = environmentUrl("login/"); window.OgritechAdminNotifications?.stop(); await supabaseClient.auth.signOut(); sessionStorage.clear(); window.location.replace(loginUrl); });
}

async function initializeDashboard() {
    try { if (!await validatePlatformAdmin()) return; await loadData(); populateSelectors(); refreshViews(); bindEvents(); initializeAdminNavigation(); $("adminLoading").classList.add("hidden"); window.OgritechAdminNotifications?.initialize(); }
    catch (error) { $("adminLoading").textContent = `Não foi possível carregar a administração da Ogritech. ${error?.message || "Tente atualizar a página."}`; console.error("Erro no painel Ogritech:", error); }
}
function decorateAdminTables() {
    document.querySelectorAll(".business-table").forEach((table) => {
        const labels = [...table.querySelectorAll("thead th")].map((heading) => heading.textContent.trim());
        table.querySelectorAll("tbody tr").forEach((row) => [...row.children].forEach((cell, index) => { cell.dataset.label = labels[index] || ""; }));
    });
    $("newUserButton").disabled = !businesses.some(isMenuBusiness);
    $("newInvoiceButton").disabled = !businesses.some(isMenuBusiness);
    window.OgritechAdminLayout?.organizeActions();
}
const adminViews = {
    overview: ["Resumo", "Acompanhe sua carteira de catálogos e acesse as tarefas do dia.", ["adminSummary", "adminShortcuts", "segments"]],
    traffic: ["Tráfego e conversão", "Acompanhe visitas, cliques e o avanço das pessoas pelo site e pela plataforma.", ["traffic"]],
    businesses: ["Negócios", "Consulte os catálogos e mantenha os cadastros organizados.", ["businesses"]],
    users: ["Acessos", "Gerencie proprietários e equipe dos seus clientes.", ["users"]],
    plans: ["Planos", "Confira os valores e as regras cadastrados para o produto.", ["plans"]],
    products: ["Assinaturas", "Consulte e gerencie o acesso ao catálogo por negócio.", ["products"]],
    support: ["Atendimento humano", "Solicitações de retorno recebidas pelo Ajudante Ogritech.", ["support"]],
    trialReviews: ["Revisão de testes", "Analise cadastros com dados já utilizados antes de liberar outro teste.", ["trialReviews"]],
    billing: ["Financeiro", "Acompanhe faturas, recebimentos e registros financeiros.", ["billing"]],
    account: ["Conta", "Gerencie a aparência do painel e sua sessão administrativa.", ["adminAccount"]]
};
const adminAreaFor = key => key === "traffic" ? "overview" : ["trialReviews", "support"].includes(key) ? "businesses" : ["products", "plans"].includes(key) ? "billing" : key;
function selectAdminView(focus = false) {
    const requested = location.hash.slice(1); const key = Object.hasOwn(adminViews, requested) ? requested : "overview";
    const [title, description, visible] = adminViews[key];
    const area = adminAreaFor(key);
    const areaTitles = { overview: "Resumo", businesses: "Negócios", users: "Acessos", billing: "Financeiro", account: "Conta" };
    $("adminViewTitle").textContent = key === "traffic" ? title : areaTitles[area] || title; $("adminViewDescription").textContent = description;
    if (document.body) document.body.dataset.adminArea = area;
    ["adminSummary", "adminShortcuts", "segments", "businesses", "users", "plans", "products", "billing", "trialReviews", "support", "adminAccount", "traffic"].forEach((id) => { $(id).hidden = !visible.includes(id); });
    document.querySelectorAll(".platform-menu a").forEach((link) => {
        const active = link.getAttribute("href") === `#${area}`; link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
    });
    $("adminSectionTabs").hidden = !["overview", "businesses", "billing"].includes(area);
    document.querySelectorAll("[data-admin-group]").forEach(link => {
        link.hidden = link.dataset.adminGroup !== area;
        const active = link.getAttribute("href") === `#${key}`;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
    });
    if (key === "traffic") window.OgritechUsageAdmin?.load();
    if (key === "support") window.loadOgritechHumanSupport?.();
    if (key === "trialReviews") window.loadOgritechTrialReviews?.();
    if (focus) { $("adminViewTitle").focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: "instant" }); }
}
function initializeAdminNavigation() {
    selectAdminView(); window.addEventListener("hashchange", () => selectAdminView(true));
    window.addEventListener("popstate", () => selectAdminView(true));
    document.addEventListener("click", (event) => {
        const link = event.target.closest('a[href^="#"]');
        if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const hash = link.getAttribute("href"), key = hash.slice(1);
        if (!Object.hasOwn(adminViews, key)) return;
        event.preventDefault();
        if (location.hash !== hash) history.pushState(null, "", hash);
        selectAdminView(true);
    });
    document.addEventListener("keydown", (event) => {
        const modal = document.querySelector(".platform-modal:not(.hidden)"); if (!modal) return;
        if (event.key === "Escape") { event.preventDefault(); closeModals(); return; }
        if (event.key !== "Tab") return;
        const controls = [...modal.querySelectorAll('button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),a[href]')].filter((element) => element.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    });
}
initializeDashboard();
