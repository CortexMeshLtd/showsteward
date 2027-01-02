Feature: Each theme, and each widget, keeps its own HTML

  @core @86/one-widget-own-html @looks/one-widget-in-one-theme
  Scenario: One goal bar has HTML of its own, only in the theme I made it in
    Given the theme "My Marquee" is on stream
    And I have the layout "Main", with:
      | widget   | name        |
      | Goal bar | Nether fund |
      | Goal bar | New roof    |
    When I change the HTML of "New roof" in "My Marquee" to "a red bar"
    And I save the theme "My Marquee"
    Then on stream, "New roof" is drawn with "a red bar"
    And on stream, "Nether fund" looks as it did
    When I change the HTML of "Goal bar" in "My Marquee" to "a blue bar"
    And I save the theme "My Marquee"
    Then on stream, "Nether fund" is drawn with "a blue bar"
    And on stream, "New roof" is drawn with "a red bar"
    When I put the theme "Creeper Cosy" on stream
    Then on stream, "New roof" is drawn with "Creeper Cosy's HTML"
    When I put the theme "My Marquee" on stream
    And I change the HTML of "New roof" in "My Marquee" to "the same as the others"
    And I save the theme "My Marquee"
    Then on stream, "New roof" is drawn with "a blue bar"

  @core @looks/own-html-goes-with-its-widget
  Scenario: A widget's own HTML goes when I have deleted the widget and next save the theme
    Given I have the layout "Main", with:
      | widget   | name        |
      | Goal bar | Nether fund |
      | Goal bar | New roof    |
    And in the theme "My Marquee", "New roof" is drawn with "a red bar"
    When I delete the widget "New roof"
    And I change the HTML of "Counter" in "My Marquee" to "a red number"
    And I save the theme "My Marquee"
    Then in the theme "My Marquee", "New roof" is drawn with "nothing of its own"
    And on stream, "Nether fund" looks as it did

  @screen @looks/one-widget-starts-the-same
  Scenario: A widget's own HTML starts as a copy of the others'
    Given I have the layout "Main", with:
      | widget   | name        |
      | Goal bar | Nether fund |
      | Goal bar | New roof    |
    And the HTML of "Goal bar" is open in the theme "My Marquee"
    When I choose "New roof" in the menu of "More"
    Then the editor has "the same HTML as every other goal bar"
    And the page says "Only New roof has this HTML, and only in My Marquee."
    And I can choose "Goal bar: New roof, not saved" for "Widget or alert"

  @screen @looks/settings-lead-to-its-own-html
  Scenario: Once a widget has HTML of its own, its settings lead straight to it
    Given the theme "My Marquee" is on stream
    And I have the layout "Main", with:
      | widget   | name        |
      | Goal bar | Nether fund |
      | Goal bar | New roof    |
    And in the theme "My Marquee", "New roof" is drawn with "a red bar"
    When I open the settings of the widget "New roof"
    And I press "Edit its look in My Marquee"
    Then the theme "My Marquee" opens at "New roof"

  @core @86/themes-keep-their-html @looks/copied-theme-has-its-own-html
  Scenario: The theme on stream brings its own HTML, and a copy goes its own way
    Given in the theme "My Marquee", "Goal bar" is drawn with "a red bar"
    And in the theme "Creeper Cosy", "Goal bar" is drawn with "a blue bar"
    When I put the theme "Creeper Cosy" on stream
    Then on stream, "Goal bar" is drawn with "a blue bar"
    When I put the theme "My Marquee" on stream
    Then on stream, "Goal bar" is drawn with "a red bar"
    And in the theme "Creeper Cosy", "Goal bar" is drawn with "a blue bar"
    When I change the HTML of "Goal bar" in "My Marquee" to "a green bar"
    And I copy the theme "My Marquee" as "Marquee 2"
    Then in the theme "Marquee 2", "Goal bar" is drawn with "a red bar"
    And I have no unsaved HTML in "Marquee 2"
    When I change the HTML of "Goal bar" in "Marquee 2" to "a gold bar"
    And I save the theme "Marquee 2"
    Then in the theme "Marquee 2", "Goal bar" is drawn with "a gold bar"
    And in the theme "My Marquee", "Goal bar" is drawn with "a red bar"
