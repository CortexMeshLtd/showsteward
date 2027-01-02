Feature: Changing a theme that comes with ShowSteward

  @screen @9e/edit-built-in-theme
  Scenario: Another accent stays in Clean, and any other change goes in a copy
    Given the theme "Clean" is on stream
    And I have the theme "Clean" open
    When I set "Accent" to "green"
    Then the preview draws:
      | part       | what   | is    |
      | Alert card | Accent | green |
    And I am not asked anything
    When I press "Undo"
    Then "Accent" is set to "White"
    When I set "Border" to "6 px"
    Then I am asked "Make Clean your own"
    And "Name" has the words "My Clean"
    And "Put it on my stream with the change" is on
    When I answer "Cancel"
    Then "Border" is set to "0 px"
    And there is no theme "My Clean"
    When I set "Border" to "6 px"
    And I answer "Make the copy"
    Then "My Clean" opens
    And "Border" is set to "6 px"

  @screen @looks/copy-of-a-theme-off-stream
  Scenario: A copy of a theme that isn't on stream, when I have one with that name
    Given the theme "Clean" is on stream
    And I have the theme "My Cosy"
    And I have the theme "Cosy" open
    When I set "Border" to "6 px"
    Then I am asked "Make Cosy your own"
    And "Name" has the words "My Cosy 2"
    And the page has no "Put it on my stream with the change"
    When I answer "Cancel"
    And I choose "Pictures and fonts"
    And I press "Add…"
    Then I am asked "Make Cosy your own"

  @screen @looks/first-save-puts-the-copy-on-stream
  Scenario: My copy takes the built-in theme's place on stream when I first save it
    Given the theme "Marquee" is on stream
    When I open the HTML of "Goal bar" in "Marquee"
    And I answer "Make the copy"
    And I type "<b>{name}</b>" in "HTML"
    Then the theme "Marquee" is on stream
    When I press "Save"
    Then I am told "Saved. My Marquee is now on your stream."
    And the theme "My Marquee" is on stream

  @core @looks/copied-alerts-have-no-problems
  Scenario: The alerts' HTML in my copy has no problems, though only a wishlist gift has a picture
    When I copy the theme "Marquee" as "My Marquee"
    Then the HTML of "Alert card" in "My Marquee" has "{picture}" in it, and no problems

  @core @looks/copy-takes-stream
  Scenario Outline: The copy takes the built-in theme's place on stream only when I say so
    Given the theme "Clean" is on stream
    When I make the theme "My Clean", with:
      | what                                | is       |
      | Copy of                             | Clean    |
      | Border                              | 6 px     |
      | Put it on my stream with the change | <switch> |
    Then the theme "<theme>" is on stream
    And on stream, the theme draws:
      | part       | what   | is       |
      | Alert card | Border | <border> |
    And the theme "Clean" is as I left it

    Examples:
      | switch | theme    | border |
      | on     | My Clean | 6 px   |
      | off    | Clean    | 0 px   |
