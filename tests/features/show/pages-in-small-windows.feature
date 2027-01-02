Feature: The show's pages in small windows

  @screen @52/small-windows @53/small-windows-larger-text @59/credits-small-window @59/recap-small-window @62/narrow-light-keyboard @show/raid-welcome-small-window
  Scenario Outline: Nothing is cut off in a small window with larger text
    Given <what there is>
    And "Text size" is set to "125%"
    And "Theme" is set to "<theme>"
    When <window>
    And I open "<page>"
    Then nothing is cut off
    And the keyboard reaches everything on the page

    Examples:
      | what there is                           | window                                 | page                          | theme |
      | the show is in the part "Chat"          | the dashboard is as small as it goes   | the Running order panel       | Dark  |
      | the show is in the part "Chat"          | the dashboard is on a portrait monitor | the Running order panel       | Dark  |
      | the show is in the part "Chat"          | the Studio is as small as it goes      | Running order                 | Dark  |
      | the show is in the part "Chat"          | the Studio is on a portrait monitor    | Running order                 | Dark  |
      | the show is in the part "Chat"          | the Studio is as small as it goes      | Running order, Chat           | Dark  |
      | the pre-show check says "Not ready yet" | the dashboard is as small as it goes   | the Running order panel       | Dark  |
      | the pre-show check says "Not ready yet" | the Studio is as small as it goes      | Running order, Pre-show check | Dark  |
      | I started a rehearsal                   | the dashboard is as small as it goes   | the Rehearsal bar             | Light |
      | I started a rehearsal                   | the dashboard is as small as it goes   | the Rehearsal bar             | Dark  |
      | no show is running                      | the Studio is as small as it goes      | Raid welcome                  | Dark  |
      | I have a recap of a long stream         | the Studio is 900 by 640               | Recaps                        | Light |
      | I have a recap of a long stream         | the Studio is 900 by 640               | Recaps                        | Dark  |
      | my layout "Ending" has end credits      | the Studio is 900 by 640               | End credits                   | Light |
      | my layout "Ending" has end credits      | the Studio is 900 by 640               | End credits                   | Dark  |
