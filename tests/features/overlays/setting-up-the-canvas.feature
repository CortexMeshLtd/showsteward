Feature: A new overlay, the size of my OBS picture

  @core @32d/new-install-just-alerts
  Scenario: A new install has one layout with just Alerts
    Given I have just installed ShowSteward
    And OBS has the scenes:
      | scene    | layout |
      | Gameplay |        |
    And the scene on air is "Gameplay"
    When I start ShowSteward
    Then my layouts are:
      | name |
      | Main |
    And the layout "Main" has:
      | widget  |
      | Alerts  |
      | Effects |
    And the address of "Main" ends in "/overlay/1"
    And "Demo in OBS" is on
    When I give the scene "Gameplay" the layout "Main"
    Then nothing shows on stream
    When Kettle_Kat follows me
    Then viewers see "Kettle_Kat"
    When Kettle_Kat's follow alert finishes
    Then nothing shows on stream

  @core @32d/old-setup-without-source
  Scenario: Nothing old in OBS, so nothing to ask
    Given I have the layouts "Main" and "Breaks" from before each had its own source
    And OBS has the scenes:
      | scene    | layout | sources   |
      | Gameplay |        |           |
      | BRB      |        | My camera |
    When I start ShowSteward
    Then the address of "Main" ends in "/overlay/1"
    And the address of "Breaks" ends in "/overlay/2"
    And I am not asked anything
    And nothing changes in OBS
    When I give the scene "BRB" the layout "Breaks"
    Then OBS has the scenes:
      | scene    | layout |
      | Gameplay |        |
      | BRB      | Breaks |

  @screen @overlays/no-scenes-seen-yet
  Scenario: Choosing scenes before OBS has ever been open
    Given I have just installed ShowSteward
    When I open the Overlay layouts page
    And I press "Choose scenes…"
    Then the page says "ShowSteward hasn't seen your OBS scenes yet. Open OBS and they show here."

  @screen @32c/canvas-size-from-obs
  Scenario: The size of my layouts follows OBS
    Given OBS's canvas is 1920 by 1080
    When I open the Overlay layouts page
    Then the page says "1920 × 1080 · detected from OBS"
    When OBS closes
    And 1 second passes
    Then the page says "1920 × 1080"
    And the page doesn't say "detected from OBS"
    When OBS opens
    And OBS's canvas is 1080 by 1920
    Then the page says "OBS is 1080 × 1920; your layouts are 1920 × 1080"
    When I press "Fit the layout to it"
    Then I am told "The layout now fits 1080 × 1920"
    And the page says "1080 × 1920"
    When I press "Undo"
    Then the page says "1920 × 1080"
    And every widget is where it was

  @core @overlays/fitted-to-a-new-canvas
  Scenario: Every layout is fitted at once, and each widget keeps its distance from its corner
    Given the layout "Main" is 1920 by 1080
    And the layout "Main" has:
      | widget   | side to side      | up and down        |
      | Chat     | 48 from the left  | 48 from the bottom |
      | Goal bar | 48 from the right | 54 from the top    |
      | Alerts   | fills it          | fills it           |
    And I have the layout "Breaks"
    When I fit my layouts to 1080 by 1920
    Then the layout "Main" is 1080 by 1920
    And the layout "Main" has:
      | widget   | side to side      | up and down        |
      | Chat     | 27 from the left  | 27 from the bottom |
      | Goal bar | 27 from the right | 30 from the top    |
      | Alerts   | fills it          | fills it           |
    When I fit my layouts to 2560 by 1440
    Then the layout "Main" is 2560 by 1440
    And the layout "Breaks" is 2560 by 1440
