Feature: HTML for just one alert, or one size of it

  @core @87/look-on-one-alert @87/look-on-variation
  Scenario: Every alert has my card, but for Cheer and one of its sizes
    Given the cheer alert has:
      | what  | is                     |
      | Sizes | 1,000 or more, 1 to 99 |
    And the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for:
      | widget               |
      | Alert card           |
      | Cheer                |
      | Cheer, 1,000 or more |
    When Kettle_Kat follows me
    And OtherStreamer raids me with 42 viewers
    And Kettle_Kat cheers 999 bits
    And Rookwood cheers 1000 bits
    Then the alerts play with:
      | who           | alert  | HTML                          |
      | Kettle_Kat    | follow | mine for Alert card           |
      | OtherStreamer | raid   | mine for Alert card           |
      | Kettle_Kat    | cheer  | mine for Cheer                |
      | Rookwood      | cheer  | mine for Cheer, 1,000 or more |
    When I move "1,000 or more" below "1 to 99"
    And Rookwood cheers 1000 bits
    Then the alerts play with:
      | who      | alert | HTML                          |
      | Rookwood | cheer | mine for Cheer, 1,000 or more |
    When I change the HTML of "Cheer" in "My Marquee" to "the same as the others"
    And I save the theme "My Marquee"
    And Kettle_Kat cheers 100 bits
    Then the alerts play with:
      | who        | alert | HTML                |
      | Kettle_Kat | cheer | mine for Alert card |
    When I put the theme "Neon" on stream
    And Kettle_Kat cheers 100 bits
    Then the alerts play with:
      | who        | alert | HTML   |
      | Kettle_Kat | cheer | Neon's |

  @screen @looks/alert-says-its-look
  Scenario: From Cheer's page to its place in the theme
    Given the theme "My Marquee" is on stream
    And the cheer alert has:
      | what        | is        |
      | Second line | {message} |
    When I open the cheer alert
    Then the page says:
      | words                     |
      | Looks as in My Marquee    |
      | The theme's own animation |
    When I press "Change how it looks in My Marquee"
    Then the theme "My Marquee" opens at "Cheer"
    When I press "Edit the HTML"
    Then the page says "Cheer has the same HTML as the others."

  @screen @looks/alert-with-its-own-html
  Scenario: Cheer's page says that it has HTML of its own, and what that leaves out
    Given the theme "My Marquee" is on stream
    And the cheer alert has:
      | what        | is        |
      | Second line | {message} |
    And the HTML of "Cheer" is open in the theme "My Marquee"
    When I type "<b>{main}</b>" in "HTML"
    And I press "Save"
    Then I am told "Saved. My Marquee is updated in OBS."
    When I open the cheer alert
    Then the page says:
      | words                                                         |
      | HTML of its own                                               |
      | Your HTML doesn't show this line: there is no {second} in it. |
    When I press "Change how it looks in My Marquee"
    Then the page says "HTML just for this alert."

  @screen @looks/look-of-a-size
  Scenario: From a size of Cheer to how it looks
    Given the theme "My Marquee" is on stream
    And the cheer alert has:
      | what  | is                         |
      | Sizes | 100 or more, 1,000 or more |
    When I open the sizes of the cheer alert
    And I press "How line 2 looks in My Marquee"
    Then "Cheer, 1,000 bits or more" is chosen
    And the preview shows "Cheered 1000 bits"
    When I press "Edit the HTML"
    And I type "<b>{main}</b>" in "HTML"
    And I press "Save"
    Then I am told "Saved. My Marquee is updated in OBS."
    When I open the sizes of the cheer alert
    And I press "How line 2 looks in My Marquee"
    Then the page says "HTML just for this size."
    When I choose "Raid"
    Then the page doesn't say "HTML just for this"
