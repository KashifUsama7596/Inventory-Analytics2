"""
Stockout Risk Prediction Dashboard
==================================
Interactive inventory management and Random Forest stockout prediction app
built with Streamlit, scikit-learn, and Plotly for Streamlit Community Cloud.
"""

from __future__ import annotations

from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split

# ---------------------------------------------------------------------------
# Page Configuration & Styling
# ---------------------------------------------------------------------------
st.set_page_config(
    page_title="Stockout Risk Predictor",
    page_icon="📦",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.markdown(
    """
    <style>
    .block-container {
        padding-top: 1.5rem;
        padding-bottom: 2rem;
    }
    [data-testid="stMetric"] {
        background-color: #FFFFFF;
        border: 1px solid #E2E8F0;
        padding: 14px 16px;
        border-radius: 8px;
    }
    </style>
    """,
    unsafe_allow_html=True,
)

FEATURE_COLUMNS: List[str] = [
    "current_stock",
    "daily_sales_avg",
    "sales_std",
    "lead_time_days",
    "reorder_point",
    "safety_stock",
    "open_po_qty",
    "days_of_supply",
    "lead_time_demand",
    "stock_to_rop_ratio",
    "sales_trend_pct",
]

FEATURE_LABELS: Dict[str, str] = {
    "current_stock": "Current Stock",
    "daily_sales_avg": "Daily Sales Avg",
    "sales_std": "Sales Volatility (Std)",
    "lead_time_days": "Lead Time (Days)",
    "reorder_point": "Reorder Point",
    "safety_stock": "Safety Stock",
    "open_po_qty": "Open PO Quantity",
    "days_of_supply": "Days of Supply",
    "lead_time_demand": "Lead-Time Demand",
    "stock_to_rop_ratio": "Stock / Reorder Point",
    "sales_trend_pct": "Sales Trend (%)",
}


# ---------------------------------------------------------------------------
# Data Loading & Feature Engineering
# ---------------------------------------------------------------------------
@st.cache_data
def generate_fallback_dataset() -> pd.DataFrame:
    """Load sample_inventory.csv if present, otherwise synthesize a 40-SKU dataset."""
    sample_path = Path(__file__).parent / "sample_inventory.csv"
    if sample_path.exists():
        return pd.read_csv(sample_path)

    rng = np.random.default_rng(42)
    categories = [
        "Electronics",
        "Apparel",
        "Home & Kitchen",
        "Personal Care",
        "Office Supplies",
    ]
    rows = []
    for i in range(1, 41):
        cat = categories[(i - 1) % len(categories)]
        daily_sales = round(float(rng.uniform(5.5, 20.0)), 1)
        sales_std = round(float(daily_sales * rng.uniform(0.15, 0.35)), 1)
        lead_time = int(rng.integers(7, 17))
        safety_stock = int(round(daily_sales * 3.5))
        reorder_point = int(round(daily_sales * lead_time + safety_stock))
        # Create realistic mix of low, medium, and high stock situations
        coverage_factor = float(rng.choice([0.35, 0.75, 1.15, 1.9], p=[0.28, 0.27, 0.25, 0.20]))
        current_stock = max(8, int(round(reorder_point * coverage_factor)))
        open_po = int(rng.choice([0, 0, 0, 25, 40]))
        unit_cost = round(float(rng.uniform(4.5, 65.0)), 2)
        unit_price = round(unit_cost * float(rng.uniform(2.2, 3.3)), 2)

        base_weekly = daily_sales * 7.0
        slope = float(rng.uniform(-0.04, 0.14))
        weekly = [
            max(5, int(round(base_weekly * (1 + slope * (w / 7.0)) + rng.normal(0, sales_std * 1.5))))
            for w in range(8)
        ]

        dos = current_stock / max(daily_sales, 0.1)
        stockout = int((current_stock + open_po) < (daily_sales * lead_time + 0.5 * safety_stock) or dos < lead_time)

        rows.append(
            {
                "sku": f"SKU-{1000 + i}",
                "product_name": f"{cat.split()[0]} Item {i:02d}",
                "category": cat,
                "supplier": f"Supplier {(i % 6) + 1}",
                "current_stock": current_stock,
                "reorder_point": reorder_point,
                "safety_stock": safety_stock,
                "unit_cost": unit_cost,
                "unit_price": unit_price,
                "daily_sales_avg": daily_sales,
                "sales_std": sales_std,
                "lead_time_days": lead_time,
                "open_po_qty": open_po,
                **{f"sales_w{w+1}": weekly[w] for w in range(8)},
                "stockout_occurred": stockout,
            }
        )
    return pd.DataFrame(rows)


def normalize_and_engineer_features(raw_df: pd.DataFrame) -> Tuple[pd.DataFrame, bool]:
    """
    Validate and standardize uploaded CSV columns, filling optional fields safely
    and computing engineered inventory features for the Random Forest model.
    Returns (processed_df, has_ground_truth_label).
    """
    df = raw_df.copy()
    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]

    aliases = {
        "product_id": "sku",
        "item_id": "sku",
        "item_code": "sku",
        "name": "product_name",
        "item_name": "product_name",
        "stock": "current_stock",
        "stock_on_hand": "current_stock",
        "quantity": "current_stock",
        "inventory": "current_stock",
        "avg_daily_sales": "daily_sales_avg",
        "daily_demand": "daily_sales_avg",
        "daily_sales": "daily_sales_avg",
        "lead_time": "lead_time_days",
        "rop": "reorder_point",
        "cost": "unit_cost",
        "price": "unit_price",
        "stockout": "stockout_occurred",
        "stocked_out": "stockout_occurred",
        "stockout_history": "stockout_occurred",
    }
    for src, dst in aliases.items():
        if src in df.columns and dst not in df.columns:
            df[dst] = df[src]

    if "sku" not in df.columns:
        df["sku"] = [f"SKU-{i+1:04d}" for i in range(len(df))]
    if "product_name" not in df.columns:
        df["product_name"] = df["sku"].astype(str)
    if "category" not in df.columns:
        df["category"] = "General"
    if "supplier" not in df.columns:
        df["supplier"] = "Primary Supplier"

    numeric_defaults = {
        "current_stock": 50.0,
        "daily_sales_avg": 5.0,
        "lead_time_days": 10.0,
        "unit_cost": 15.0,
        "open_po_qty": 0.0,
    }
    for col, default_val in numeric_defaults.items():
        if col not in df.columns:
            df[col] = default_val
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(default_val).clip(lower=0)

    if "unit_price" not in df.columns:
        df["unit_price"] = (df["unit_cost"] * 2.4).round(2)
    else:
        df["unit_price"] = pd.to_numeric(df["unit_price"], errors="coerce").fillna(df["unit_cost"] * 2.4)

    if "sales_std" not in df.columns:
        df["sales_std"] = (df["daily_sales_avg"] * 0.22).round(2)
    else:
        df["sales_std"] = pd.to_numeric(df["sales_std"], errors="coerce").fillna(df["daily_sales_avg"] * 0.22)

    if "safety_stock" not in df.columns:
        df["safety_stock"] = (1.65 * df["sales_std"] * np.sqrt(df["lead_time_days"].clip(lower=1))).round(0)
    else:
        df["safety_stock"] = pd.to_numeric(df["safety_stock"], errors="coerce").fillna(20.0)

    if "reorder_point" not in df.columns:
        df["reorder_point"] = (df["daily_sales_avg"] * df["lead_time_days"] + df["safety_stock"]).round(0)
    else:
        df["reorder_point"] = pd.to_numeric(df["reorder_point"], errors="coerce").fillna(
            df["daily_sales_avg"] * df["lead_time_days"] + df["safety_stock"]
        )

    # Weekly sales columns (synthesize if absent so trend charts remain populated)
    week_cols = [f"sales_w{i}" for i in range(1, 9)]
    if not all(c in df.columns for c in week_cols):
        rng = np.random.default_rng(101)
        for idx in range(len(df)):
            base = float(df.loc[idx, "daily_sales_avg"]) * 7.0
            std = float(df.loc[idx, "sales_std"])
            for w in range(1, 9):
                col = f"sales_w{w}"
                if col not in df.columns:
                    df.loc[idx, col] = max(1, int(round(base + rng.normal(0, std * 1.4))))
    for c in week_cols:
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(df["daily_sales_avg"] * 7.0)

    # Engineered features
    df["days_of_supply"] = (df["current_stock"] / df["daily_sales_avg"].clip(lower=0.1)).round(1)
    df["lead_time_demand"] = (df["daily_sales_avg"] * df["lead_time_days"]).round(1)
    df["stock_to_rop_ratio"] = (df["current_stock"] / df["reorder_point"].clip(lower=1.0)).round(2)

    early_avg = df[["sales_w1", "sales_w2", "sales_w3", "sales_w4"]].mean(axis=1).clip(lower=0.1)
    recent_avg = df[["sales_w5", "sales_w6", "sales_w7", "sales_w8"]].mean(axis=1)
    df["sales_trend_pct"] = (((recent_avg - early_avg) / early_avg) * 100.0).round(1)

    has_ground_truth = "stockout_occurred" in df.columns
    if has_ground_truth:
        df["stockout_occurred"] = (
            pd.to_numeric(df["stockout_occurred"], errors="coerce")
            .fillna(0)
            .astype(int)
            .clip(0, 1)
        )
    else:
        # Derive baseline operational label when historical flag is absent
        effective_stock = df["current_stock"] + df["open_po_qty"]
        demand_buffer = df["lead_time_demand"] + 0.5 * df["safety_stock"]
        df["stockout_occurred"] = ((effective_stock < demand_buffer) | (df["days_of_supply"] < df["lead_time_days"])).astype(int)

    return df, has_ground_truth


# ---------------------------------------------------------------------------
# Random Forest Training & Evaluation
# ---------------------------------------------------------------------------
def build_augmented_training_data(df: pd.DataFrame) -> Tuple[pd.DataFrame, pd.Series]:
    """
    Ensure sufficient sample size and class balance when small CSVs are uploaded
    by augmenting with jittered historical observations around the dataset distribution.
    """
    X_base = df[FEATURE_COLUMNS].copy()
    y_base = df["stockout_occurred"].copy()

    if len(df) >= 120 and y_base.nunique() == 2:
        return X_base, y_base

    rng = np.random.default_rng(42)
    aug_rows = []
    aug_labels = []
    target_multiplier = max(4, int(np.ceil(160 / max(len(df), 1))))

    for _ in range(target_multiplier):
        sampled = df.sample(n=len(df), replace=True, random_state=int(rng.integers(0, 10000))).reset_index(drop=True)
        noise_stock = rng.normal(1.0, 0.16, size=len(sampled))
        noise_sales = rng.normal(1.0, 0.12, size=len(sampled))
        sampled["current_stock"] = (sampled["current_stock"] * noise_stock).clip(lower=1)
        sampled["daily_sales_avg"] = (sampled["daily_sales_avg"] * noise_sales).clip(lower=0.5)
        sampled["days_of_supply"] = sampled["current_stock"] / sampled["daily_sales_avg"].clip(lower=0.1)
        sampled["lead_time_demand"] = sampled["daily_sales_avg"] * sampled["lead_time_days"]
        sampled["stock_to_rop_ratio"] = sampled["current_stock"] / sampled["reorder_point"].clip(lower=1)

        effective_stock = sampled["current_stock"] + sampled["open_po_qty"]
        threshold = sampled["lead_time_demand"] + 0.45 * sampled["safety_stock"]
        label = ((effective_stock < threshold) | (sampled["days_of_supply"] < sampled["lead_time_days"])).astype(int)

        aug_rows.append(sampled[FEATURE_COLUMNS])
        aug_labels.append(label)

    X_aug = pd.concat([X_base] + aug_rows, ignore_index=True)
    y_aug = pd.concat([y_base] + aug_labels, ignore_index=True)
    return X_aug, y_aug


def train_and_evaluate_model(
    df: pd.DataFrame,
    n_estimators: int,
    max_depth: int,
    test_size: float,
    high_threshold: float,
    medium_threshold: float,
    target_coverage_days: int,
) -> Tuple[pd.DataFrame, Dict]:
    X, y = build_augmented_training_data(df)

    stratify_arg = y if y.nunique() > 1 else None
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=42, stratify=stratify_arg
    )

    model = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_leaf=2,
        class_weight="balanced",
        random_state=42,
        n_jobs=-1,
    )
    model.fit(X_train, y_train)

    y_pred = model.predict(X_test)
    y_prob_test = model.predict_proba(X_test)[:, 1] if len(model.classes_) > 1 else np.zeros(len(X_test))

    metrics = {
        "accuracy": float(accuracy_score(y_test, y_pred)),
        "precision": float(precision_score(y_test, y_pred, zero_division=0)),
        "recall": float(recall_score(y_test, y_pred, zero_division=0)),
        "f1": float(f1_score(y_test, y_pred, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_test, y_prob_test)) if y_test.nunique() > 1 else 0.0,
        "confusion_matrix": confusion_matrix(y_test, y_pred, labels=[0, 1]),
        "classification_report": classification_report(
            y_test,
            y_pred,
            labels=[0, 1],
            target_names=["No Stockout (0)", "Stockout (1)"],
            output_dict=True,
            zero_division=0,
        ),
        "feature_importances": pd.DataFrame(
            {
                "feature": [FEATURE_LABELS[c] for c in FEATURE_COLUMNS],
                "importance": model.feature_importances_,
            }
        ).sort_values("importance", ascending=True),
        "train_samples": len(X_train),
        "test_samples": len(X_test),
    }

    # Predict probabilities on the actual inventory catalog
    X_catalog = df[FEATURE_COLUMNS]
    if len(model.classes_) > 1:
        risk_probs = model.predict_proba(X_catalog)[:, 1]
    else:
        risk_probs = np.full(len(df), float(model.classes_[0]))

    result = df.copy()
    result["stockout_probability"] = np.round(risk_probs * 100.0, 1)

    def assign_risk(prob: float) -> str:
        if prob >= high_threshold:
            return "High"
        if prob >= medium_threshold:
            return "Medium"
        return "Low"

    result["risk_category"] = [assign_risk(p) for p in risk_probs]

    # Restocking calculation
    target_stock = (
        result["daily_sales_avg"] * (result["lead_time_days"] + target_coverage_days)
        + result["safety_stock"]
    )
    net_available = result["current_stock"] + result["open_po_qty"]
    result["recommended_order_qty"] = np.maximum(0, np.ceil(target_stock - net_available)).astype(int)
    result["estimated_order_cost"] = (result["recommended_order_qty"] * result["unit_cost"]).round(2)

    today = date.today()
    order_by_dates = []
    actions = []
    for _, row in result.iterrows():
        buffer_days = max(0, int(np.floor(row["days_of_supply"] - row["lead_time_days"])))
        order_by_dates.append((today + timedelta(days=buffer_days)).isoformat())
        if row["risk_category"] == "High" and row["recommended_order_qty"] > 0:
            actions.append("Order Immediately")
        elif row["risk_category"] == "Medium" and row["recommended_order_qty"] > 0:
            actions.append("Schedule This Week")
        elif row["recommended_order_qty"] > 0:
            actions.append("Monitor & Plan")
        else:
            actions.append("Adequate Stock")

    result["order_by_date"] = order_by_dates
    result["recommended_action"] = actions
    return result, metrics


# ---------------------------------------------------------------------------
# Sidebar Controls
# ---------------------------------------------------------------------------
with st.sidebar:
    st.title("Inventory Controls")
    uploaded_file = st.file_uploader(
        "Upload Inventory CSV",
        type=["csv"],
        help="Upload a CSV containing SKU, current stock, daily sales average, lead time, and reorder point.",
    )

    sample_df = generate_fallback_dataset()
    st.download_button(
        label="Download Sample CSV Template",
        data=sample_df.to_csv(index=False).encode("utf-8"),
        file_name="sample_inventory.csv",
        mime="text/csv",
        use_container_width=True,
    )

    st.divider()
    st.subheader("Random Forest Parameters")
    n_estimators = st.slider("Number of Trees (n_estimators)", min_value=50, max_value=300, value=150, step=25)
    max_depth = st.slider("Max Tree Depth", min_value=3, max_value=15, value=8, step=1)
    test_size = st.slider("Validation Split (%)", min_value=15, max_value=40, value=25, step=5) / 100.0

    st.divider()
    st.subheader("Risk & Restock Policy")
    high_threshold = st.slider("High Risk Threshold (%)", min_value=50, max_value=85, value=65, step=5) / 100.0
    medium_threshold = st.slider("Medium Risk Threshold (%)", min_value=20, max_value=49, value=35, step=5) / 100.0
    target_coverage_days = st.slider("Target Stock Coverage (Days)", min_value=7, max_value=45, value=21, step=7)

# Load & validate dataset
if uploaded_file is not None:
    try:
        raw_df = pd.read_csv(uploaded_file)
        data_source_label = f"Uploaded file: {uploaded_file.name}"
    except Exception as exc:
        st.error(f"Could not parse CSV file: {exc}")
        st.stop()
else:
    raw_df = sample_df
    data_source_label = "Sample 40-SKU Retail Inventory Dataset"

processed_df, has_ground_truth = normalize_and_engineer_features(raw_df)
predictions_df, model_metrics = train_and_evaluate_model(
    processed_df,
    n_estimators=n_estimators,
    max_depth=max_depth,
    test_size=test_size,
    high_threshold=high_threshold,
    medium_threshold=medium_threshold,
    target_coverage_days=target_coverage_days,
)

# ---------------------------------------------------------------------------
# Header & Top KPI Summary
# ---------------------------------------------------------------------------
st.title("Stockout Risk Prediction Dashboard")
st.caption(
    f"{data_source_label} · Random Forest Classifier ({n_estimators} trees, max depth {max_depth}) · "
    f"{len(predictions_df)} SKUs analyzed"
)

high_count = int((predictions_df["risk_category"] == "High").sum())
medium_count = int((predictions_df["risk_category"] == "Medium").sum())
low_count = int((predictions_df["risk_category"] == "Low").sum())
total_restock_cost = float(predictions_df["estimated_order_cost"].sum())

kpi1, kpi2, kpi3, kpi4, kpi5 = st.columns(5)
kpi1.metric("Total SKUs", f"{len(predictions_df)}")
kpi2.metric("High Risk SKUs", f"{high_count}", delta=f"{high_count/max(len(predictions_df),1)*100:.0f}% of catalog", delta_color="inverse")
kpi3.metric("Medium Risk SKUs", f"{medium_count}")
kpi4.metric("Model Accuracy", f"{model_metrics['accuracy']*100:.1f}%")
kpi5.metric("Est. Restock Budget", f"${total_restock_cost:,.0f}")

# ---------------------------------------------------------------------------
# Workspace Tabs
# ---------------------------------------------------------------------------
tab_overview, tab_predictions, tab_restock, tab_model = st.tabs(
    ["Overview & Trends", "Risk Predictions", "Restock Recommendations", "Model Performance"]
)

RISK_COLOR_MAP = {"High": "#DC2626", "Medium": "#D97706", "Low": "#16A34A"}

with tab_overview:
    col_left, col_right = st.columns([3, 2])

    with col_left:
        st.subheader("Inventory Levels vs. Reorder Point (Top 15 At-Risk SKUs)")
        top_at_risk = predictions_df.sort_values("stockout_probability", ascending=False).head(15)
        fig_inv = go.Figure()
        fig_inv.add_trace(
            go.Bar(
                x=top_at_risk["sku"],
                y=top_at_risk["current_stock"],
                name="Current Stock",
                marker_color=[RISK_COLOR_MAP[r] for r in top_at_risk["risk_category"]],
                hovertemplate="<b>%{x}</b><br>Current Stock: %{y} units<extra></extra>",
            )
        )
        fig_inv.add_trace(
            go.Scatter(
                x=top_at_risk["sku"],
                y=top_at_risk["reorder_point"],
                mode="lines+markers",
                name="Reorder Point",
                line=dict(color="#0F172A", width=2, dash="dash"),
                marker=dict(size=7, symbol="diamond"),
                hovertemplate="<b>%{x}</b><br>Reorder Point: %{y} units<extra></extra>",
            )
        )
        fig_inv.update_layout(
            height=380,
            margin=dict(l=10, r=10, t=20, b=10),
            plot_bgcolor="white",
            paper_bgcolor="white",
            legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
            yaxis=dict(title="Units", gridcolor="#F1F5F9"),
            xaxis=dict(title="SKU"),
        )
        st.plotly_chart(fig_inv, use_container_width=True)

    with col_right:
        st.subheader("Stockout Risk Distribution")
        risk_counts = (
            predictions_df["risk_category"]
            .value_counts()
            .reindex(["High", "Medium", "Low"], fill_value=0)
            .reset_index()
        )
        risk_counts.columns = ["Risk Category", "Count"]
        fig_donut = px.pie(
            risk_counts,
            names="Risk Category",
            values="Count",
            hole=0.55,
            color="Risk Category",
            color_discrete_map=RISK_COLOR_MAP,
        )
        fig_donut.update_layout(
            height=380,
            margin=dict(l=10, r=10, t=20, b=10),
            paper_bgcolor="white",
            legend=dict(orientation="h", yanchor="bottom", y=-0.05, xanchor="center", x=0.5),
        )
        fig_donut.update_traces(textinfo="value+percent", textposition="inside")
        st.plotly_chart(fig_donut, use_container_width=True)

    col_trend, col_scatter = st.columns(2)

    with col_trend:
        st.subheader("8-Week Sales Velocity by Category")
        week_cols = [f"sales_w{i}" for i in range(1, 9)]
        cat_weekly = predictions_df.groupby("category")[week_cols].sum().reset_index()
        cat_melted = cat_weekly.melt(id_vars="category", var_name="Week", value_name="Units Sold")
        cat_melted["Week"] = cat_melted["Week"].str.replace("sales_w", "W")
        fig_trend = px.line(
            cat_melted,
            x="Week",
            y="Units Sold",
            color="category",
            markers=True,
        )
        fig_trend.update_layout(
            height=350,
            margin=dict(l=10, r=10, t=20, b=10),
            plot_bgcolor="white",
            paper_bgcolor="white",
            yaxis=dict(gridcolor="#F1F5F9"),
            legend=dict(title="Category", orientation="h", yanchor="bottom", y=1.02, x=0),
        )
        st.plotly_chart(fig_trend, use_container_width=True)

    with col_scatter:
        st.subheader("Days of Supply vs. Supplier Lead Time")
        fig_scatter = px.scatter(
            predictions_df,
            x="lead_time_days",
            y="days_of_supply",
            color="risk_category",
            size="daily_sales_avg",
            hover_data=["sku", "product_name", "stockout_probability"],
            color_discrete_map=RISK_COLOR_MAP,
            category_orders={"risk_category": ["High", "Medium", "Low"]},
        )
        max_lt = max(int(predictions_df["lead_time_days"].max()) + 2, 20)
        fig_scatter.add_trace(
            go.Scatter(
                x=[0, max_lt],
                y=[0, max_lt],
                mode="lines",
                name="Stockout Boundary (DoS = Lead Time)",
                line=dict(color="#475569", dash="dot", width=1.5),
            )
        )
        fig_scatter.update_layout(
            height=350,
            margin=dict(l=10, r=10, t=20, b=10),
            plot_bgcolor="white",
            paper_bgcolor="white",
            xaxis=dict(title="Supplier Lead Time (Days)", gridcolor="#F1F5F9"),
            yaxis=dict(title="Days of Supply Remaining", gridcolor="#F1F5F9"),
        )
        st.plotly_chart(fig_scatter, use_container_width=True)


with tab_predictions:
    f1, f2, f3 = st.columns([2, 1, 1])
    with f1:
        search_query = st.text_input("Search SKU or Product Name", placeholder="e.g. SKU-1001 or Charger")
    with f2:
        selected_risk = st.multiselect("Risk Category", ["High", "Medium", "Low"], default=["High", "Medium", "Low"])
    with f3:
        categories = sorted(predictions_df["category"].unique().tolist())
        selected_categories = st.multiselect("Category", categories, default=categories)

    filtered_df = predictions_df[
        predictions_df["risk_category"].isin(selected_risk)
        & predictions_df["category"].isin(selected_categories)
    ]
    if search_query.strip():
        q = search_query.strip().lower()
        filtered_df = filtered_df[
            filtered_df["sku"].str.lower().str.contains(q)
            | filtered_df["product_name"].str.lower().str.contains(q)
        ]

    display_cols = [
        "sku",
        "product_name",
        "category",
        "current_stock",
        "reorder_point",
        "daily_sales_avg",
        "days_of_supply",
        "lead_time_days",
        "stockout_probability",
        "risk_category",
    ]
    st.dataframe(
        filtered_df[display_cols].sort_values("stockout_probability", ascending=False),
        use_container_width=True,
        hide_index=True,
        column_config={
            "stockout_probability": st.column_config.ProgressColumn(
                "Stockout Risk (%)", min_value=0, max_value=100, format="%.1f%%"
            ),
            "daily_sales_avg": st.column_config.NumberColumn("Daily Sales", format="%.1f"),
            "days_of_supply": st.column_config.NumberColumn("Days of Supply", format="%.1f d"),
        },
    )

    if not filtered_df.empty:
        st.subheader("SKU Demand Trend Inspector")
        sku_choice = st.selectbox(
            "Select a SKU to inspect 8-week demand trend",
            options=filtered_df.sort_values("stockout_probability", ascending=False)["sku"].tolist(),
        )
        sku_row = filtered_df[filtered_df["sku"] == sku_choice].iloc[0]
        weeks = [f"Week {i}" for i in range(1, 9)]
        values = [float(sku_row[f"sales_w{i}"]) for i in range(1, 9)]

        fig_sku = go.Figure()
        fig_sku.add_trace(
            go.Scatter(
                x=weeks,
                y=values,
                mode="lines+markers",
                name="Weekly Sales",
                line=dict(color="#1D4ED8", width=3),
                fill="tozeroy",
                fillcolor="rgba(29, 78, 216, 0.08)",
            )
        )
        fig_sku.update_layout(
            title=f"{sku_row['sku']} — {sku_row['product_name']} ({sku_row['risk_category']} Risk · {sku_row['stockout_probability']}%)",
            height=290,
            margin=dict(l=10, r=10, t=45, b=10),
            plot_bgcolor="white",
            paper_bgcolor="white",
            yaxis=dict(title="Units Sold / Week", gridcolor="#F1F5F9"),
        )
        st.plotly_chart(fig_sku, use_container_width=True)


with tab_restock:
    st.subheader("Prioritized Restocking Recommendations")
    restock_df = predictions_df[predictions_df["recommended_order_qty"] > 0].sort_values(
        ["stockout_probability", "estimated_order_cost"], ascending=[False, False]
    )

    r1, r2, r3 = st.columns(3)
    r1.metric("SKUs Requiring Reorder", f"{len(restock_df)}")
    r2.metric("Total Units to Order", f"{int(restock_df['recommended_order_qty'].sum()):,}")
    r3.metric("Total Purchase Order Value", f"${restock_df['estimated_order_cost'].sum():,.2f}")

    restock_cols = [
        "sku",
        "product_name",
        "supplier",
        "risk_category",
        "stockout_probability",
        "current_stock",
        "open_po_qty",
        "recommended_order_qty",
        "order_by_date",
        "estimated_order_cost",
        "recommended_action",
    ]
    st.dataframe(
        restock_df[restock_cols],
        use_container_width=True,
        hide_index=True,
        column_config={
            "stockout_probability": st.column_config.NumberColumn("Risk (%)", format="%.1f%%"),
            "estimated_order_cost": st.column_config.NumberColumn("Est. Cost ($)", format="$%.2f"),
        },
    )

    csv_buffer = BytesIO()
    restock_df[restock_cols].to_csv(csv_buffer, index=False)
    st.download_button(
        label="Download Restock Purchase Order CSV",
        data=csv_buffer.getvalue(),
        file_name=f"restock_recommendations_{date.today().isoformat()}.csv",
        mime="text/csv",
        type="primary",
    )


with tab_model:
    st.subheader("Random Forest Classifier Performance")
    m1, m2, m3, m4, m5 = st.columns(5)
    m1.metric("Accuracy", f"{model_metrics['accuracy']*100:.1f}%")
    m2.metric("Precision", f"{model_metrics['precision']*100:.1f}%")
    m3.metric("Recall", f"{model_metrics['recall']*100:.1f}%")
    m4.metric("F1 Score", f"{model_metrics['f1']*100:.1f}%")
    m5.metric("ROC AUC", f"{model_metrics['roc_auc']:.3f}")

    c_left, c_right = st.columns(2)
    with c_left:
        st.subheader("Confusion Matrix (Validation Set)")
        cm = model_metrics["confusion_matrix"]
        fig_cm = px.imshow(
            cm,
            text_auto=True,
            x=["Predicted Safe (0)", "Predicted Stockout (1)"],
            y=["Actual Safe (0)", "Actual Stockout (1)"],
            color_continuous_scale="Blues",
        )
        fig_cm.update_layout(height=340, margin=dict(l=10, r=10, t=20, b=10), coloraxis_showscale=False)
        st.plotly_chart(fig_cm, use_container_width=True)

    with c_right:
        st.subheader("Feature Importance (Gini Impurity Reduction)")
        fi_df = model_metrics["feature_importances"]
        fig_fi = px.bar(
            fi_df,
            x="importance",
            y="feature",
            orientation="h",
            color_discrete_sequence=["#1D4ED8"],
        )
        fig_fi.update_layout(
            height=340,
            margin=dict(l=10, r=10, t=20, b=10),
            plot_bgcolor="white",
            paper_bgcolor="white",
            xaxis=dict(title="Relative Importance", gridcolor="#F1F5F9"),
            yaxis=dict(title=""),
        )
        st.plotly_chart(fig_fi, use_container_width=True)

    st.subheader("Classification Report")
    report_df = pd.DataFrame(model_metrics["classification_report"]).T.round(3)
    st.dataframe(report_df, use_container_width=True)
