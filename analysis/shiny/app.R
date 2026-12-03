# FloodScope Nepal R Shiny research explorer.
# Run from repository root: Rscript -e 'shiny::runApp("analysis/shiny")'
suppressPackageStartupMessages({library(shiny);library(sf);library(leaflet);library(ggplot2);library(dplyr)})
file <- file.path('data','processed','reach_statistics.geojson')
if (file.exists(file)) {
  reaches <- st_read(file, quiet=TRUE) |> st_transform(4326)
} else reaches <- NULL
ui <- fluidPage(
  tags$head(tags$style(HTML('body{font-family:system-ui;background:#f7f9fa;color:#183846}.well{background:#fff;border:1px solid #e5ecec;border-radius:10px} .btn{background:#246f77;color:white}'))),
  titlePanel('FloodScope Nepal | R Spatial Research Explorer'),
  p('Original statistical workflow · potential exposure only · no damage inference'),
  sidebarLayout(
    sidebarPanel(width=3,
      selectInput('metric','Compare indicator',choices=c('Observed affected area (ha)'='area_ha','Mapped coverage (%)'='coverage_pct','Potentially exposed buildings'='buildings_exposed','Potentially exposed road length (km)'='roads_exposed_km')),
      selectInput('reach','Focus on reach',choices=c('All'='all',if(!is.null(reaches))setNames(as.character(reaches$reach_id),as.character(reaches$reach_id)) else NULL)),
      downloadButton('download','Download CSV'),
      hr(),helpText('Input must be produced by analysis/R/01_exposure_analysis.R; missing results are not simulated.')
    ),
    mainPanel(width=9,
      if(is.null(reaches)) div(class='alert alert-warning','No validated analysis output. Prepare source files and run the R analysis pipeline first.') else NULL,
      leafletOutput('map', height=440),
      plotOutput('comparison',height=310),
      tableOutput('table')
    )
  )
)
server <- function(input,output,session){
  chosen <- reactive({if(is.null(reaches))return(NULL);if(input$reach=='all')reaches else reaches[reaches$reach_id==input$reach,]})
  output$map <- renderLeaflet({
    map<-leaflet() |> addProviderTiles(providers$CartoDB.Positron)
    if(is.null(reaches))return(map |> setView(lng=85.35,lat=28.02,zoom=8))
    map |> addPolygons(data=chosen(), color='#327b83',fillColor='#5da0a2',fillOpacity=.3,weight=2,
                       label=~as.character(reach_id)) |> fitBounds(lng1=85.0,lat1=27.7,lng2=85.75,lat2=28.45)
  })
  output$comparison <- renderPlot({
    validate(need(!is.null(reaches),'Run the R analysis first'))
    field <- input$metric
    x <- st_drop_geometry(chosen())
    validate(need(nrow(x)>0,'No reach selected'),need(any(!is.na(x[[field]])),'No valid observations for indicator'))
    ggplot(x,aes(x=reach_id,y=.data[[field]]))+geom_col(fill='#347f87',width=.75)+labs(x='River reach',y=names(c('Observed affected area (ha)'='area_ha','Mapped coverage (%)'='coverage_pct','Potentially exposed buildings'='buildings_exposed','Potentially exposed road length (km)'='roads_exposed_km'))[match(field,c('area_ha','coverage_pct','buildings_exposed','roads_exposed_km'))])+theme_minimal(base_size=12)+theme(axis.text.x=element_text(angle=45,hjust=1))
  })
  output$table <- renderTable({if(is.null(chosen()))return(NULL);st_drop_geometry(chosen())},digits=2)
  output$download <- downloadHandler(filename=function()'floodscope_reach_statistics.csv',content=function(file){if(is.null(reaches))stop('No data');write.csv(st_drop_geometry(chosen()),file,row.names=FALSE)})
}
shinyApp(ui,server)
