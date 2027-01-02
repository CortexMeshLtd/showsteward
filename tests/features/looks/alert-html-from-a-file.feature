Feature: Alerts' HTML that came in a file

  @screen @87/look-from-file-or-theme
  Scenario Outline: A card for alerts somebody made plays before I can use it
    Given I have the file "<file>", with:
      | what                | is         |
      | HTML for Alert card | somebody's |
    When I look at the HTML for "Alert card" in "<file>"
    Then I can't press "<use>"
    And the page says "It can be kept once you have seen it"
    When the preview has drawn it
    Then I can press "<use>"
    And the preview has played the alert
    And the page has a time line and "Try it as"
    And the page says:
      | words                               |
      | Nothing in it can run as a program  |
      | It can't see your alerts            |
      | It can't change when an alert plays |

    Examples:
      | file                    | use     |
      | card.showsteward-look   | Use it  |
      | arcade.showsteward.html | Keep it |

  @core @looks/added-theme-alert-card
  Scenario: My alerts have the card of the theme I added, with my words and sounds
    Given the cheer alert has:
      | what       | is                       |
      | First line | {user} threw {bits} bits |
      | Sound      | Fanfare                  |
    And I have the file "arcade.showsteward.html", with:
      | what                | is         |
      | Name                | Arcade     |
      | HTML for Alert card | somebody's |
    When I keep the HTML in "arcade.showsteward.html" for "Alert card"
    And I answer "Add theme"
    And I put the theme "Arcade" on stream
    And Kettle_Kat cheers 100 bits
    Then the alerts play with:
      | who        | alert | HTML                | words                     | sound   |
      | Kettle_Kat | cheer | mine for Alert card | Kettle_Kat threw 100 bits | Fanfare |

  @screen @87/look-never-finishes @87/look-hides-donation
  Scenario: Cards that go wrong as a donation are found before I use them
    Given I have these files:
      | name                   | as a cheer | as a donation              |
      | stuck.showsteward-look | is quick   | never finishes being drawn |
      | shy.showsteward-look   | shows      | has words nobody can see   |
      | good.showsteward-look  | shows      | shows                      |
    And the HTML of "Alert card" is open in the theme "My Marquee"
    When I look at the HTML for "Alert card" in "stuck.showsteward-look"
    Then "Try it as" is set to "Donation"
    And "Donation" is the first choice for "Try it as"
    And the page says "It never finishes drawing a donation"
    And the page has no "Use it"
    When I look at the HTML for "Alert card" in "shy.showsteward-look"
    Then the page says:
      | words                                                      |
      | Its words can't be seen in one kind of alert               |
      | Donation. Your viewers have the built-in card for that one |
    And I can press "Use it"
    When I look at the HTML for "Alert card" in "good.showsteward-look"
    Then the preview shows "Donation"
    And I can press "Use it"

  @screen @looks/stuck-card-not-saved
  Scenario: HTML that never finishes drawing a donation can't be saved
    Given the theme "My Marquee" is on stream
    And the HTML of "Alert card" is open in the theme "My Marquee"
    When I type "<p>HTML that never finishes as a donation</p>" in "HTML"
    And I press "Save"
    Then I am told that it is not saved, and why
    When I open "Checks"
    Then the page says "It never finishes drawing a donation"
    When Kettle_Kat donates £5.00 on Ko-fi
    Then the alerts play with:
      | who        | alert    | HTML         |
      | Kettle_Kat | donation | the built-in |
